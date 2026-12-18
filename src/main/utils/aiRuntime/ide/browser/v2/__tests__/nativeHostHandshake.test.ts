/**
 * @jest-environment node
 */
// info Browser Relay v2 原生主机握手集成测试：真实子进程、真实 WebSocket 与发现文件

import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { WebSocketServer, type WebSocket } from 'ws';

import { resolveRelayDiscoveryPath, writeRelayDiscovery } from '../nativeHost';
import { createRelayTargetBinding } from '../../browserTargetIdentity';

jest.setTimeout(20000);

/** 原生主机脚本 */
const HOST_SCRIPT = path.resolve(
  __dirname,
  '..',
  '..',
  '..',
  '..',
  '..',
  '..',
  '..',
  '..',
  'resources',
  'browser-relay',
  'native-host',
  'host.mjs',
);

/** 原生帧编码 */
function encodeFrame(message: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(message), 'utf8');
  const header = Buffer.alloc(4);
  header.writeUInt32LE(body.length, 0);
  return Buffer.concat([header, body]);
}

/** 等待子进程输出指定消息 */
function waitForFrame(
  child: ChildProcessWithoutNullStreams,
  predicate: (message: Record<string, unknown>) => boolean,
  timeoutMs = 8000,
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let buffer = Buffer.alloc(0);
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('等待原生主机消息超时'));
    }, timeoutMs);
    const onData = (chunk: Buffer): void => {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= 4) {
        const length = buffer.readUInt32LE(0);
        if (buffer.length < 4 + length) {
          return;
        }
        const body = buffer.subarray(4, 4 + length);
        buffer = buffer.subarray(4 + length);
        const message = JSON.parse(body.toString('utf8')) as Record<string, unknown>;
        if (predicate(message)) {
          cleanup();
          resolve(message);
          return;
        }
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
}

/** 等待服务器收到指定文本 */
function waitForSocketText(socket: WebSocket, expected: string, timeoutMs = 8000): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('等待 relay 数据超时'));
    }, timeoutMs);
    const onMessage = (data: Buffer): void => {
      if (data.toString('utf8') === expected) {
        cleanup();
        resolve();
      }
    };
    const cleanup = (): void => {
      clearTimeout(timer);
      socket.off('message', onMessage);
    };
    socket.on('message', onMessage);
  });
}

describe('Browser Relay v2 原生主机握手', () => {
  let tempRoot = '';
  let child: ChildProcessWithoutNullStreams | null = null;
  let server: WebSocketServer | null = null;

  afterEach(async () => {
    child?.kill();
    child = null;
    if (server) {
      await new Promise<void>((resolve) => server?.close(() => resolve()));
      server = null;
    }
    await rm(tempRoot, { recursive: true, force: true });
  });

  it('连接发现端点并双向转发 relay 消息', async () => {
    tempRoot = await mkdtemp(path.join(os.tmpdir(), 'yuna-host-link-'));
    const token = 'handshake-token-1234567890';
    server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
    await new Promise<void>((resolve) => server?.once('listening', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('WebSocket 服务未监听');
    }
    const socketPromise = new Promise<WebSocket>((resolve) => {
      server?.once('connection', (socket) => resolve(socket));
    });
    await writeRelayDiscovery({
      targetPath: resolveRelayDiscoveryPath(tempRoot),
      port: address.port,
      token,
      pid: process.pid,
    });

    child = spawn(process.execPath, [HOST_SCRIPT], {
      env: { ...process.env, YUNA_USER_DATA_DIR: tempRoot },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    child.stdin.write(encodeFrame({ t: 'link', extensionId: 'a'.repeat(32) }));
    const linked = await waitForFrame(child, (message) => message.t === 'linked');
    expect(linked.t).toBe('linked');

    const socket = await socketPromise;
    socket.send('hello-from-relay');
    const forwarded = await waitForFrame(child, (message) => message.t === 'relay');
    expect(forwarded.line).toBe('hello-from-relay');

    const received = waitForSocketText(socket, 'from-extension');
    child.stdin.write(encodeFrame({ t: 'relay', line: 'from-extension' }));
    await received;
  });

  it('目标凭证不匹配时拒绝接入并明确回执', async () => {
    tempRoot = await mkdtemp(path.join(os.tmpdir(), 'yuna-host-binding-'));
    const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
    await new Promise<void>((resolve) => server?.once('listening', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('WebSocket 服务未监听');
    }
    await writeRelayDiscovery({
      targetPath: resolveRelayDiscoveryPath(tempRoot),
      port: address.port,
      token: 'target-binding-token',
      pid: process.pid,
      targetIdentity: { browserId: 'chrome', profileKey: 'profile-a' },
    });

    child = spawn(process.execPath, [HOST_SCRIPT], {
      env: { ...process.env, YUNA_USER_DATA_DIR: tempRoot },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    child.stdin.write(
      encodeFrame({
        t: 'link',
        extensionId: 'a'.repeat(32),
        targetBinding: createRelayTargetBinding({
          targetId: 'restore-target',
          expiresAt: Date.now() + 60_000,
          nonce: 'mismatch-nonce',
          identity: { browserId: 'edge', profileKey: 'profile-b' },
        }),
      }),
    );

    const rejected = await waitForFrame(child, (message) => message.t === 'unlinked');
    expect(rejected.reason).toBe('target-binding-mismatch');
  });
});
