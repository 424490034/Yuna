/**
 * @jest-environment node
 */
// info 原生消息主机拒绝原因透出测试：未建立链路时端口被浏览器关闭也要回传 hostError

import { createExtensionSandbox } from './helpers/extensionSandbox';

/** 原生消息端口桩 */
interface NativePortStub {
  onMessage: { addListener(listener: (message: unknown) => void): void };
  onDisconnect: { addListener(listener: () => void): void };
  postMessage(message: unknown): void;
  disconnect(): void;
}

/** 连接实例最小形状 */
interface RelayConnection {
  connect(): void;
  dispose(): void;
  getStatus(): {
    connected: boolean;
    mode: string;
    extensionVersion?: string;
    hostError?: string;
  };
}

/** 构造 relay 依赖桩并加载真实 worker 脚本 */
function loadRelay(refusal: string): {
  connection: RelayConnection;
  triggerDisconnect: () => void;
} {
  let disconnectListener: (() => void) | undefined;
  const port: NativePortStub = {
    onMessage: { addListener: () => undefined },
    onDisconnect: { addListener: (listener) => (disconnectListener = listener) },
    postMessage: () => undefined,
    disconnect: () => undefined,
  };
  const chrome = {
    runtime: {
      id: 'test-extension-id',
      connectNative: () => port,
      sendMessage: async () => undefined,
      lastError: { message: refusal },
    },
  };
  const relayNamespace = {
    protocol: {
      NATIVE_HOST: 'sh.yuna.browser',
      LEGACY_RELAY_PORT: 9224,
      createChunkCollector: () => ({ reset: () => undefined, push: () => undefined }),
      isRecord: () => true,
      parseLine: () => null,
      errorMessage: (error: unknown) => String(error),
    },
    tabs: {
      listTabSnapshots: async () => [],
      getAttachedTabIds: async () => [],
    },
    identity: {
      instanceId: async () => 'instance',
      browserSession: async () => 'session',
    },
    calls: {
      RelayCalls: class {
        failAll(): void {}
        settle(): void {}
      },
    },
    relayRpc: { runRelayRpc: async () => ({}) },
  };
  class WebSocketStub {
    readyState = 0;
    send(): void {}
    close(): void {}
  }
  const sandbox = createExtensionSandbox({
    globals: {
      YunaRelay: relayNamespace,
      chrome,
      WebSocket: WebSocketStub,
    },
  });
  sandbox.run('worker/relay.js');
  const relay = sandbox.relay().relay as {
    createRelayConnection(options: { onStatus?: (status: unknown) => void }): RelayConnection;
  };
  const connection = relay.createRelayConnection({});
  return {
    connection,
    triggerDisconnect: () => disconnectListener?.(),
  };
}

describe('原生消息主机拒绝原因', () => {
  it('端口在任何链路建立前被拒绝时把浏览器原因写入状态', () => {
    const refusal = 'Access to the specified native messaging host is forbidden.';
    const { connection, triggerDisconnect } = loadRelay(refusal);
    connection.connect();
    triggerDisconnect();

    expect(connection.getStatus()).toMatchObject({
      connected: false,
      hostError: refusal,
    });
    connection.dispose();
  });
});
