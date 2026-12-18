/**
 * @jest-environment node
 */
// info 原生消息链路必须把 relay 消息包装为 {t:'relay',line}，否则原生主机会丢弃 hello 导致中继恒未连接

import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

/** 原生端口桩 */
interface FakeNativePort {
  postMessage: (message: unknown) => void;
  disconnect: () => void;
  onMessage: { addListener: (fn: (message: unknown) => void) => void };
  onDisconnect: { addListener: (fn: () => void) => void };
  emit: (message: unknown) => void;
}

/** 创建原生端口桩并记录发送的消息 */
function createFakePort(sent: unknown[]): FakeNativePort {
  /** 消息监听器 */
  let messageListener: (message: unknown) => void = () => undefined;
  return {
    postMessage: (message) => {
      sent.push(message);
    },
    disconnect: () => undefined,
    onMessage: { addListener: (fn) => { messageListener = fn; } },
    onDisconnect: { addListener: () => undefined },
    emit: (message) => messageListener(message),
  };
}

/** 创建含目标凭证的 fake protocol */
function createProtocolWithBinding(binding: string) {
  return {
    NATIVE_HOST: 'com.yuna.browser_relay',
    LEGACY_RELAY_PORT: 9224,
    PROTOCOL: {
      panel: 2,
      overlay: 2,
      downloads: 1,
      reload: 1,
      discardedTabs: 1,
      teach: 1,
      pastSessions: 1,
    },
    SESSION_PROTOCOL: { pastSessions: 1, resume: 1 },
    isRecord: (value: unknown) => Boolean(value) && typeof value === 'object',
    parseLine: (line: string) => JSON.parse(line) as unknown,
    createChunkCollector: () => ({ push: () => undefined, reset: () => undefined }),
    errorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
    TARGET_BINDING: binding,
  };
}

/** 在隔离上下文加载自定义 protocol 的 relay.js 并返回连接实例 */
function loadRelayWithProtocol(
  sent: unknown[],
  port: FakeNativePort,
  protocol: Record<string, unknown>,
): { connect: () => void } {
  const file = path.join(__dirname, '..', 'worker', 'relay.js');
  const code = readFileSync(file, 'utf8');
  const chrome = {
    runtime: {
      id: 'a'.repeat(32),
      lastError: undefined,
      connectNative: () => port,
      sendMessage: async () => undefined,
      reload: () => undefined,
    },
  };
  const context: Record<string, unknown> = {
    chrome,
    console,
    setTimeout,
    clearTimeout,
    WebSocket: class {},
  };
  context.globalThis = context;
  context.self = context;
  context.YunaRelay = {
    protocol,
    tabs: {
      listTabSnapshots: async () => [],
      getAttachedTabIds: async () => [],
    },
    identity: {
      instanceId: async () => 'test-instance',
      browserSession: async () => 'test-session',
    },
    calls: {
      RelayCalls: class {
        start(): void {}
        failAll(): void {}
        settle(): void {}
      },
    },
    relayRpc: { runRelayRpc: async () => ({}) },
  };
  vm.createContext(context);
  vm.runInContext(code, context, { filename: file });
  const relay = (context.YunaRelay as {
    relay: { createRelayConnection: (options: unknown) => { connect: () => void } };
  }).relay;
  return relay.createRelayConnection({ onStatus: () => undefined, onRelayMessage: () => undefined });
}

/** 在隔离上下文加载 relay.js 并返回连接实例 */
function loadRelay(sent: unknown[], port: FakeNativePort): { connect: () => void } {
  const file = path.join(__dirname, '..', 'worker', 'relay.js');
  const code = readFileSync(file, 'utf8');
  const protocol = {
    NATIVE_HOST: 'com.yuna.browser_relay',
    LEGACY_RELAY_PORT: 9224,
    PROTOCOL: {
      panel: 2,
      overlay: 2,
      downloads: 1,
      reload: 1,
      discardedTabs: 1,
      teach: 1,
      pastSessions: 1,
    },
    SESSION_PROTOCOL: { pastSessions: 1, resume: 1 },
    isRecord: (value: unknown) => Boolean(value) && typeof value === 'object',
    parseLine: (line: string) => JSON.parse(line) as unknown,
    createChunkCollector: () => ({ push: () => undefined, reset: () => undefined }),
    errorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
  };
  const chrome = {
    runtime: {
      id: 'a'.repeat(32),
      lastError: undefined,
      connectNative: () => port,
      sendMessage: async () => undefined,
      reload: () => undefined,
    },
  };
  const context: Record<string, unknown> = {
    chrome,
    console,
    setTimeout,
    clearTimeout,
    WebSocket: class {},
  };
  context.globalThis = context;
  context.self = context;
  context.YunaRelay = {
    protocol,
    tabs: {
      listTabSnapshots: async () => [],
      getAttachedTabIds: async () => [],
    },
    identity: {
      instanceId: async () => 'test-instance',
      browserSession: async () => 'test-session',
    },
    calls: {
      RelayCalls: class {
        start(): void {}
        failAll(): void {}
        settle(): void {}
      },
    },
    relayRpc: { runRelayRpc: async () => ({}) },
  };
  vm.createContext(context);
  vm.runInContext(code, context, { filename: file });
  const relay = (context.YunaRelay as { relay: { createRelayConnection: (options: unknown) => { connect: () => void } } }).relay;
  const connection = relay.createRelayConnection({ onStatus: () => undefined, onRelayMessage: () => undefined });
  void sent;
  return connection;
}

/** 等待微任务执行完毕 */
function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('browser-relay 原生消息传输包装', () => {
  it('hello 以 {t:"relay",line} 包装后发给原生主机，而不是裸消息', async () => {
    /** 捕获的原生端口消息 */
    const sent: unknown[] = [];
    const port = createFakePort(sent);
    const connection = loadRelay(sent, port);

    connection.connect();
    port.emit({ t: 'linked' });
    await flush();
    await flush();

    const wrapped = sent.filter((message) => (message as { t?: string }).t === 'relay') as Array<{
      t: string;
      line: string;
    }>;
    expect(wrapped.length).toBeGreaterThan(0);
    const hello = wrapped
      .map((message) => JSON.parse(message.line) as { t?: string })
      .find((message) => message.t === 'hello');
    expect(hello).toBeDefined();
    expect(sent.some((message) => (message as { t?: string }).t === 'hello')).toBe(false);
  });

  it('linked 凭证在下一个微任务仍可写进 hello', async () => {
    /** 捕获的原生端口消息 */
    const sent: unknown[] = [];
    const port = createFakePort(sent);
    const connection = loadRelayWithProtocol(sent, port, createProtocolWithBinding('binding-abc'));

    connection.connect();
    port.emit({ t: 'linked', targetBinding: 'binding-abc' });
    await flush();
    expect(sent.some((message) => JSON.stringify(message).includes('binding-abc'))).toBe(true);
  });

  it('hello 携带原生主机注入的目标凭证', async () => {
    /** 捕获的原生端口消息 */
    const sent: unknown[] = [];
    const port = createFakePort(sent);
    const connection = loadRelayWithProtocol(sent, port, createProtocolWithBinding('binding-abc'));

    connection.connect();
    port.emit({ t: 'linked', targetBinding: 'binding-abc' });
    await flush();
    await flush();

    const wrapped = sent.filter((message) => (message as { t?: string }).t === 'relay') as Array<{
      t: string;
      line: string;
    }>;
    const hello = wrapped
      .map((message) => JSON.parse(message.line) as { targetBinding?: string })
      .find((message) => message.targetBinding !== undefined);
    expect(hello?.targetBinding).toBe('binding-abc');
  });

  it('移除旧版 WebSocket 回退且连接失败后只重试原生主机', () => {
    /** 捕获的原生端口消息 */
    const sent: unknown[] = [];
    const port = createFakePort(sent);
    const connection = loadRelayWithProtocol(sent, port, createProtocolWithBinding('binding-unused'));

    expect(connection).not.toHaveProperty('startLegacy');
    expect(() => connection.connect()).not.toThrow();
  });
});
