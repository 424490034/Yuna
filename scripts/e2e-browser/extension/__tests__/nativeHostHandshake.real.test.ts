/**
 * @jest-environment node
 */
// info 原生消息宿主握手测试：启动真实 host 进程，通过 4 字节长度帧完成 ping/pong
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import * as fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';

// info 原生消息宿主源目录
const HOST_SOURCE_DIR = path.resolve(
  process.cwd(),
  'resources',
  'native-host',
);

// info 原生消息宿主名称
const HOST_NAME = 'com.yuna.download_host';

// info 原生消息协议版本
const PROTOCOL_VERSION = 1;

// info Chromium 扩展标识
const EXTENSION_ID = 'a'.repeat(32);

// info 扩展来源
const EXTENSION_ORIGIN = `chrome-extension://${EXTENSION_ID}/`;

// info 测试令牌
const TOKEN = 'e2e-token-0123456789abcdef';

// info 原生消息帧
type NativeMessage = Record<string, unknown>;

/**
 * 编码长度前缀帧
 * @param message 消息
 * @returns 帧数据
 */
function encodeFrame(message: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(message), 'utf8');
  const header = Buffer.alloc(4);
  header.writeUInt32LE(body.length, 0);
  return Buffer.concat([header, body]);
}

/**
 * 读取首个完整帧
 * @param child 子进程
 * @param timeoutMs 超时时间
 * @returns 消息
 */
function readFrame(
  child: ChildProcessWithoutNullStreams,
  timeoutMs: number,
): Promise<NativeMessage> {
  return new Promise((resolve, reject) => {
    let buffer = Buffer.alloc(0);
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('等待原生消息宿主响应超时'));
    }, timeoutMs);
    const onData = (chunk: Buffer): void => {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= 4) {
        const length = buffer.readUInt32LE(0);
        if (buffer.length < 4 + length) {
          return;
        }
        const body = buffer.subarray(4, 4 + length);
        let parsed: unknown;
        try {
          parsed = JSON.parse(body.toString('utf8'));
        } catch (error) {
          cleanup();
          reject(error);
          return;
        }
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          cleanup();
          reject(new Error('原生消息宿主响应不是对象'));
          return;
        }
        cleanup();
        resolve(parsed as NativeMessage);
        return;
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

describe('原生消息宿主握手', () => {
  jest.setTimeout(20_000);

  it('启动宿主并完成 ping/pong', async () => {
    const tempDir = fs.mkdtempSync(
      path.join(os.tmpdir(), 'yuna-host-handshake-'),
    );
    let child: ChildProcessWithoutNullStreams | null = null;
    let receivedOrigin = '';
    const server = http.createServer((request, response) => {
      request.resume();
      receivedOrigin = String(request.headers.origin ?? '');
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ authenticated: true }));
    });
    try {
      await new Promise<void>((resolve) => {
        server.listen(0, '127.0.0.1', resolve);
      });
      const address = server.address() as AddressInfo;
      fs.copyFileSync(
        path.join(HOST_SOURCE_DIR, 'host.mjs'),
        path.join(tempDir, 'host.mjs'),
      );
      fs.copyFileSync(
        path.join(HOST_SOURCE_DIR, 'host-core.js'),
        path.join(tempDir, 'host-core.js'),
      );
      fs.writeFileSync(
        path.join(tempDir, 'host-config.json'),
        `${JSON.stringify(
          {
            hostName: HOST_NAME,
            protocolVersion: PROTOCOL_VERSION,
            allowedOrigins: [EXTENSION_ORIGIN],
            allowedExtensions: [],
            bridgePorts: [address.port],
            bridgeHost: '127.0.0.1',
          },
          null,
          2,
        )}\n`,
        'utf8',
      );
      child = spawn(process.execPath, [path.join(tempDir, 'host.mjs'), EXTENSION_ORIGIN], {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
      child.stdin.write(
        encodeFrame({
          type: 'ping',
          protocolVersion: PROTOCOL_VERSION,
          origin: EXTENSION_ORIGIN,
          token: TOKEN,
          bridgePort: address.port,
        }),
      );
      const pong = await readFrame(child, 10_000);
      expect(pong).toMatchObject({
        type: 'pong',
        ok: true,
        bridgeAvailable: true,
        authenticated: true,
      });
      expect(receivedOrigin).toBe(EXTENSION_ORIGIN.slice(0, -1));
    } finally {
      if (child) {
        const exited = child;
        exited.stdin.destroy();
        exited.kill();
        await new Promise<void>((resolve) => {
          if (exited.exitCode !== null) {
            resolve();
            return;
          }
          const timer = setTimeout(resolve, 1_000);
          timer.unref?.();
          exited.once('exit', () => {
            clearTimeout(timer);
            resolve();
          });
        });
      }
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
