/**
 * @jest-environment node
 */
import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';
import { BridgeConnectionRegistry } from '../connectionRegistry';
import { TrustedClientStore } from '../tokenStore';
import type { DownloadSubmitResult } from '../types';
import {
  attachBridgeWebSocket,
  type BridgeWebSocketSecureOptions,
} from '../wsBridge';
import {
  openSecureTestClient,
  type SecureTestConnection,
} from './helpers/wsSecureClient';

/** 扩展 ID */
const EXT_ID = 'a'.repeat(32);

/** 扩展来源 */
const ORIGIN = `chrome-extension://${EXT_ID}`;

/** 安装标识 */
const INSTALL_ID = 'install-0001';

/** 测试上下文 */
interface TestContext {
  /** HTTP 服务 */
  server: http.Server;
  /** 端口 */
  port: number;
  /** 存储 */
  store: TrustedClientStore;
  /** 注册表 */
  registry: BridgeConnectionRegistry;
  /** 客户端标识 */
  clientId: string;
  /** 令牌 */
  token: string;
  /** 分离函数 */
  detach: () => void;
  /** 提交桩 */
  submit: jest.Mock<Promise<DownloadSubmitResult>, [unknown, unknown]>;
  /** 临时目录 */
  tempDir: string;
}

/** 创建测试上下文 */
const setup = async (
  secure?: BridgeWebSocketSecureOptions,
): Promise<TestContext> => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-secure-'));
  const store = new TrustedClientStore({
    filePath: path.join(tempDir, 'clients.json'),
  });
  await store.load();
  const issued = await store.add({
    browser: 'chromium',
    extensionId: EXT_ID,
    installationId: INSTALL_ID,
    origin: ORIGIN,
  });
  const server = http.createServer();
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const port = (server.address() as AddressInfo).port;
  const registry = new BridgeConnectionRegistry();
  const submit = jest.fn<
    Promise<DownloadSubmitResult>,
    [unknown, unknown]
  >();
  submit.mockResolvedValue({ taskId: 'gid-1', duplicate: false });
  const detach = attachBridgeWebSocket({
    server,
    store,
    registry,
    getPort: () => port,
    submit: (client, payload) => submit(client, payload),
    secure: { instanceId: 'instance-1', ...secure },
  });
  return {
    server,
    port,
    store,
    registry,
    clientId: issued.client.id,
    token: issued.token,
    detach,
    submit,
    tempDir,
  };
};

/** 关闭测试上下文 */
const teardown = async (context: TestContext): Promise<void> => {
  context.detach();
  await new Promise<void>((resolve) => context.server.close(() => resolve()));
  await fs.rm(context.tempDir, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 50,
  });
};

/** 建立安全连接 */
const connect = async (context: TestContext): Promise<SecureTestConnection> => {
  const connection = openSecureTestClient({
    port: context.port,
    origin: ORIGIN,
    clientId: context.clientId,
    token: context.token,
    browser: 'chromium',
    extensionId: EXT_ID,
    installationId: INSTALL_ID,
  });
  await connection.ready;
  return connection;
};

/** 简单提交帧 */
const submitFrame = (requestId: string): Record<string, unknown> => ({
  type: 'submit',
  requestId,
  payload: { url: 'https://downloads.example.com/a.bin' },
});

describe('本地 WS 桥 MBP1 安全通道', () => {
  let context: TestContext | null = null;

  afterEach(async () => {
    if (context) {
      await teardown(context);
      context = null;
    }
  });

  it('完成握手并通过加密通道提交', async () => {
    context = await setup();
    const connection = await connect(context);
    connection.sendSealed(connection.seal(submitFrame('req-1')));
    const response = await connection.nextMessage();
    expect(response).toMatchObject({
      type: 'submitResult',
      requestId: 'req-1',
      ok: true,
    });
    expect(response.result).toEqual({ taskId: 'gid-1', duplicate: false });
    expect(context.registry.connectedIds().has(context.clientId)).toBe(true);
    expect(context.submit).toHaveBeenCalledTimes(1);
    const wire = [
      ...connection.textFrames,
      ...connection.sentTextFrames,
    ].join('\n');
    expect(wire).not.toContain(context.token);
    expect(wire).not.toContain('"type":"auth"');
  });

  it('重放已使用的加密帧会被拒绝', async () => {
    context = await setup();
    const connection = await connect(context);
    const sealed = connection.seal(submitFrame('req-replay'));
    connection.sendSealed(sealed);
    await connection.nextMessage();
    connection.sendSealed(sealed);
    const closed = await connection.closed;
    expect(closed.code).toBe(4102);
    expect(closed.reason).toBe('envelope-violation');
  });

  it('错误密钥无法通过确认', async () => {
    context = await setup();
    const connection = openSecureTestClient({
      port: context.port,
      origin: ORIGIN,
      clientId: context.clientId,
      token: context.token,
      browser: 'chromium',
      extensionId: EXT_ID,
      installationId: INSTALL_ID,
      secretOverride: 'wrong-secret',
    });
    await expect(connection.ready).rejects.toThrow();
    const closed = await connection.closed;
    expect(closed.code).toBe(4105);
    expect(closed.reason).toBe('authentication-failed');
    expect(context.registry.size()).toBe(0);
  });

  it('帧上限触发密钥轮换关闭', async () => {
    context = await setup({ maxFramesPerKey: 1 });
    const connection = await connect(context);
    connection.sendSealed(connection.seal(submitFrame('req-rotate')));
    const response = await connection.nextMessage();
    expect(response.requestId).toBe('req-rotate');
    const closed = await connection.closed;
    expect(closed.code).toBe(4108);
    expect(closed.reason).toBe('rekey-required');
  });

  it('撤销客户端后连接以稳定原因断开', async () => {
    context = await setup();
    const connection = await connect(context);
    context.registry.closeClient(context.clientId);
    const closed = await connection.closed;
    expect(closed.code).toBe(4109);
    expect(closed.reason).toBe('client-revoked');
  });

  it('旧子协议升级被明确拒绝', async () => {
    context = await setup();
    const result = await new Promise<{
      status: number;
      code: string | undefined;
    }>((resolve, reject) => {
      const socket = new WebSocket(
        `ws://127.0.0.1:${context?.port}/ws`,
        ['yuna-download-bridge.v1'],
        { origin: ORIGIN },
      );
      socket.on('unexpected-response', (_req, res) => {
        resolve({
          status: res.statusCode ?? 0,
          code: res.headers['x-yuna-bridge-error'] as string | undefined,
        });
        socket.terminate();
      });
      socket.on('error', reject);
    });
    expect(result.status).toBe(403);
    expect(result.code).toBe('legacy-protocol-rejected');
  });
});
