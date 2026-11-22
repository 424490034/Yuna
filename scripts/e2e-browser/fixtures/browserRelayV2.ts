// info Browser Relay v2 E2E 夹具：真实 HTTP/WebSocket 中继端点 + 模拟 Chrome 扩展协议 + 真实原生主机
// info 缺少真实 relay 运行时或真实 Chrome 时明确返回 skipped，不用假实现冒充真实验收

import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';

import { WebSocket, WebSocketServer, type RawData } from 'ws';

import {
  resolveRelayDiscoveryPath,
  writeRelayDiscovery,
} from '../../../src/main/utils/aiRuntime/ide/browser/v2/nativeHost';

/** 原生主机脚本路径 */
const HOST_SCRIPT = path.resolve(
  __dirname,
  '..',
  '..',
  '..',
  'resources',
  'browser-relay',
  'native-host',
  'host.mjs',
);

/** 真实 relay 启动脚本路径 */
const REAL_RELAY_SCRIPT = path.resolve(__dirname, 'relayRealServer.mjs');

/** 真实 relay 模块默认路径 */
const DEFAULT_REAL_RELAY_MODULE = path.resolve(
  process.cwd(),
  'build',
  'ide',
  'node_modules',
  '@oh-my-pi',
  'pi-coding-agent',
  'src',
  'tools',
  'browser',
  'relay',
  'server.ts',
);

/** 真实 relay 运行时探测结果 */
export interface RealRelayAvailability {
  /** 是否可用 */
  available: boolean;
  /** 不可用原因 */
  reason: string;
  /** bun 可执行文件 */
  bunPath?: string;
  /** relay 模块路径 */
  modulePath?: string;
}

/** 真实 Chrome 探测结果 */
export interface RealChromeAvailability {
  /** 是否可用 */
  available: boolean;
  /** 不可用原因 */
  reason: string;
  /** 可执行文件 */
  executable?: string;
}

/** 真实 relay 启动结果 */
export interface RealRelayFixture {
  /** 是否跳过 */
  skipped: boolean;
  /** 跳过或失败原因 */
  reason: string;
  /** 真实 relay 端口 */
  port?: number;
  /** 关闭真实 relay */
  close: () => Promise<void>;
}

/** 原生消息帧 */
type NativeFrame = Record<string, unknown>;

/** 模拟 Chrome 协议夹具 */
export interface ChromeProtocolFixture {
  /** relay 动态端口 */
  relayPort: number;
  /** relay HTTP 地址 */
  relayUrl: string;
  /** 临时目录 */
  tempRoot: string;
  /** 向扩展方向发送启动消息 */
  startExtension: () => void;
  /** 扩展发给原生主机 */
  sendExtensionMessage: (message: unknown) => void;
  /** 等待原生主机下发帧 */
  waitForExtensionFrame: (
    predicate: (frame: NativeFrame) => boolean,
    timeoutMs?: number,
  ) => Promise<NativeFrame>;
  /** relay 发给扩展 */
  sendRelayLine: (line: string) => void;
  /** 等待 relay 收到扩展行 */
  waitForRelayLine: (predicate: (line: string) => boolean, timeoutMs?: number) => Promise<string>;
  /** 关闭夹具 */
  close: () => Promise<void>;
}

/** 编码原生消息帧 */
export function encodeNativeFrame(message: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(message), 'utf8');
  const header = Buffer.alloc(4);
  header.writeUInt32LE(body.length, 0);
  return Buffer.concat([header, body]);
}

/** 逐一探测可执行文件是否存在 */
function firstExisting(candidates: readonly string[]): string | undefined {
  return candidates.find((candidate) => candidate.length > 0 && existsSync(candidate));
}

/** 解析真实 Chrome 候选路径 */
function chromeCandidates(platform: NodeJS.Platform, env: NodeJS.ProcessEnv): string[] {
  if (platform === 'win32') {
    const programFiles = env.ProgramFiles ?? 'C:\\Program Files';
    const programFilesX86 = env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)';
    return [
      path.join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    ];
  }
  if (platform === 'darwin') {
    return [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    ];
  }
  return ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium'];
}

/** 探测真实 Chrome；缺失时返回明确 skipped 原因 */
export function detectRealChrome(input: {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  candidates?: readonly string[];
} = {}): RealChromeAvailability {
  const platform = input.platform ?? process.platform;
  const env = input.env ?? process.env;
  const candidates = input.candidates ?? chromeCandidates(platform, env);
  const executable = firstExisting(candidates);
  if (!executable) {
    return { available: false, reason: 'chrome-unavailable: 未找到 Chrome/Edge/Chromium 可执行文件' };
  }
  return { available: true, reason: 'ready', executable };
}

/** 探测 bun 可执行文件 */
function resolveBun(env: NodeJS.ProcessEnv): string | undefined {
  const candidates = env.YUNA_E2E_BUN ? [env.YUNA_E2E_BUN] : ['bun', 'bun.exe'];
  for (const candidate of candidates) {
    const result = spawnSync(candidate, ['--version'], { windowsHide: true, env });
    if (result.status === 0) {
      return candidate;
    }
  }
  return undefined;
}

/** 探测真实 relay 运行时；缺失时返回明确 skipped 原因 */
export function detectRealRelayRuntime(input: {
  env?: NodeJS.ProcessEnv;
  modulePath?: string;
} = {}): RealRelayAvailability {
  const env = input.env ?? process.env;
  const modulePath = input.modulePath ?? env.YUNA_E2E_RELAY_MODULE ?? DEFAULT_REAL_RELAY_MODULE;
  const bunPath = resolveBun(env);
  if (!bunPath) {
    return { available: false, reason: 'relay-runtime-unavailable: 未找到 bun 运行时', modulePath };
  }
  if (!existsSync(modulePath)) {
    return { available: false, reason: `relay-module-unavailable: ${modulePath}`, bunPath, modulePath };
  }
  return { available: true, reason: 'ready', bunPath, modulePath };
}

/** 启动真实 relay；运行时缺失时返回 skipped 而不是假成功 */
export async function startRealRelayFixture(
  input: { env?: NodeJS.ProcessEnv; modulePath?: string } = {},
): Promise<RealRelayFixture> {
  const env = input.env ?? process.env;
  const runtime = detectRealRelayRuntime({ env, modulePath: input.modulePath });
  if (!runtime.available || !runtime.bunPath || !runtime.modulePath) {
    return { skipped: true, reason: runtime.reason, close: async () => undefined };
  }
  const child = spawn(runtime.bunPath, [REAL_RELAY_SCRIPT], {
    env: {
      ...env,
      YUNA_E2E_RELAY_MODULE: runtime.modulePath,
    },
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const port = await new Promise<number>((resolve, reject) => {
    let buffer = '';
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('真实 relay 启动超时'));
    }, 20_000);
    const onData = (chunk: Buffer): void => {
      buffer += chunk.toString('utf8');
      const line = buffer.split(/\r?\n/, 1)[0] ?? '';
      if (!line.startsWith('{')) {
        return;
      }
      try {
        const parsed: unknown = JSON.parse(line);
        const value =
          parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>).port
            : undefined;
        if (typeof value === 'number' && Number.isInteger(value) && value > 0) {
          cleanup();
          resolve(value);
        }
      } catch {
        // 继续等待完整 JSON 行
      }
    };
    const onError = (error: Error): void => {
      cleanup();
      reject(error);
    };
    const cleanup = (): void => {
      clearTimeout(timer);
      child.stdout.off('data', onData);
      child.off('error', onError);
    };
    child.stdout.on('data', onData);
    child.on('error', onError);
  });
  return {
    skipped: false,
    reason: 'ready',
    port,
    close: async () => {
      child.kill();
      await new Promise<void>((resolve) => {
        if (child.exitCode !== null) {
          resolve();
          return;
        }
        child.once('exit', () => resolve());
        setTimeout(() => resolve(), 2_000).unref?.();
      });
    },
  };
}

/** 等待 WebSocket 收到文本 */
function waitForSocketText(
  socket: WebSocket,
  predicate: (line: string) => boolean,
  timeoutMs: number,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('等待 relay 数据超时'));
    }, timeoutMs);
    const onMessage = (data: RawData): void => {
      const line = data.toString();
      if (predicate(line)) {
        cleanup();
        resolve(line);
      }
    };
    const cleanup = (): void => {
      clearTimeout(timer);
      socket.off('message', onMessage);
    };
    socket.on('message', onMessage);
  });
}

/** 启动真实 HTTP/WS relay 端点并桥接真实原生主机 */
export async function startChromeProtocolFixture(): Promise<ChromeProtocolFixture> {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'yuna-relay-e2e-'));
  const token = `token-${process.pid}-${Date.now()}`;
  const sockets = new Set<WebSocket>();
  let relaySocket: WebSocket | null = null;
  let extensionStarted = false;
  let closed = false;
  let relayPort = 0;

  const server = http.createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    if (url.pathname === '/json/version') {
      const connected = relaySocket !== null && relaySocket.readyState === WebSocket.OPEN;
      response.statusCode = connected ? 200 : 503;
      response.setHeader('content-type', 'application/json');
      response.end(
        JSON.stringify({
          ompRelayVersion: '19.1.0',
          ompRelayInstance: token,
          ...(connected
            ? {
                ompExtensionVersion: '19.1.0',
                webSocketDebuggerUrl: `ws://127.0.0.1:${relayPort}/cdp`,
              }
            : { error: 'relay extension is not connected' }),
        }),
      );
      return;
    }
    if (url.pathname === '/json' || url.pathname === '/json/list') {
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify([]));
      return;
    }
    response.statusCode = 404;
    response.end('not found');
  });
  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    if (url.pathname !== '/ext' || url.searchParams.get('token') !== token) {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(request, socket, head, (client) => {
      if (relaySocket) {
        relaySocket.close();
      }
      relaySocket = client;
      sockets.add(client);
      client.on('close', () => {
        sockets.delete(client);
        if (relaySocket === client) {
          relaySocket = null;
        }
      });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;
  relayPort = address.port;
  const relayUrl = `http://127.0.0.1:${relayPort}`;

  await writeRelayDiscovery({
    targetPath: resolveRelayDiscoveryPath(tempRoot),
    port: relayPort,
    token,
    pid: process.pid,
  });

  const child = spawn(process.execPath, [HOST_SCRIPT], {
    env: { ...process.env, YUNA_USER_DATA_DIR: tempRoot },
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const frames: NativeFrame[] = [];
  const frameWaiters = new Set<{
    predicate: (frame: NativeFrame) => boolean;
    resolve: (frame: NativeFrame) => void;
  }>();
  let buffer = Buffer.alloc(0);
  const settleFrame = (frame: NativeFrame): void => {
    frames.push(frame);
    for (const waiter of Array.from(frameWaiters)) {
      if (waiter.predicate(frame)) {
        frameWaiters.delete(waiter);
        waiter.resolve(frame);
      }
    }
  };
  child.stdout.on('data', (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 4) {
      const length = buffer.readUInt32LE(0);
      if (buffer.length < 4 + length) {
        return;
      }
      const body = buffer.subarray(4, 4 + length);
      buffer = buffer.subarray(4 + length);
      const parsed: unknown = JSON.parse(body.toString('utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        settleFrame(parsed as NativeFrame);
      }
    }
  });

  /** 等待原生主机下发帧 */
  const waitForExtensionFrame = (
    predicate: (frame: NativeFrame) => boolean,
    timeoutMs = 8_000,
  ): Promise<NativeFrame> => {
    const existing = frames.find(predicate);
    if (existing) {
      return Promise.resolve(existing);
    }
    return new Promise((resolve, reject) => {
      const waiter = {
        predicate,
        resolve,
      };
      frameWaiters.add(waiter);
      setTimeout(() => {
        if (frameWaiters.delete(waiter)) {
          reject(new Error('等待原生主机消息超时'));
        }
      }, timeoutMs).unref?.();
    });
  };

  /** 启动扩展连接 */
  const startExtension = (): void => {
    if (extensionStarted) {
      return;
    }
    extensionStarted = true;
    child.stdin.write(encodeNativeFrame({ t: 'link', extensionId: 'a'.repeat(32) }));
  };

  /** 等待扩展连接完成 */
  await (async () => {
    startExtension();
    const linked = await waitForExtensionFrame((frame) => frame.t === 'linked');
    if (linked.t !== 'linked') {
      throw new Error('原生主机未返回 linked');
    }
  })();

  return {
    relayPort,
    relayUrl,
    tempRoot,
    startExtension,
    sendExtensionMessage: (message) => {
      if (!closed) {
        child.stdin.write(encodeNativeFrame(message));
      }
    },
    waitForExtensionFrame,
    sendRelayLine: (line) => {
      if (!relaySocket || relaySocket.readyState !== WebSocket.OPEN) {
        throw new Error('扩展尚未连接 relay');
      }
      relaySocket.send(line);
    },
    waitForRelayLine: async (predicate, timeoutMs = 8_000) => {
      if (!relaySocket || relaySocket.readyState !== WebSocket.OPEN) {
        throw new Error('扩展尚未连接 relay');
      }
      return waitForSocketText(relaySocket, predicate, timeoutMs);
    },
    close: async () => {
      if (closed) {
        return;
      }
      closed = true;
      child.kill();
      for (const socket of sockets) {
        socket.terminate();
      }
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await rm(tempRoot, { recursive: true, force: true });
    },
  };
}
