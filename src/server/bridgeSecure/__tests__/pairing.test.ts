/**
 * @jest-environment node
 */
import { request } from '../../__tests__/helpers/serverHarness';

jest.setTimeout(30_000);
import { startBridgeHarness } from './helpers/bridgeHarness';
import {
  openBridgeSocket,
  pairClient,
  reconnectClient,
  rejectBridgeSocket,
  sendRequest,
} from './helpers/bridgeClient';
import { openBridgeClientSocket } from './helpers/bridgeSocket';
import { readPairErrorCode } from './helpers/pairClient';

/** 操作员请求头 */
const AUTH = { authorization: 'Bearer secret-token' };
/** 测试扩展来源 */
const ORIGIN =
  'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
/** 测试扩展标识 */
const EXTENSION_ID = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
/** 测试安装标识 */
const INSTALLATION_ID = 'install-test';
/** Firefox 来源 UUID */
const FIREFOX_ID = '123e4567-e89b-42d3-a456-426614174000';
/** Firefox 来源 */
const FIREFOX_ORIGIN = `moz-extension://${FIREFOX_ID}`;
/** 桥接请求头 */
const BRIDGE_HEADER = { 'x-yuna-bridge': '1' };

/** 申请配对 nonce */
const issueNonce = async (port: number): Promise<string> => {
  const response = await request(port, '/bridge/nonce', {
    method: 'POST',
    headers: BRIDGE_HEADER,
  });
  expect(response.status).toBe(200);
  return (response.body as { nonce: string }).nonce;
};

/** 创建配对码 */
const createCode = async (port: number): Promise<string> => {
  const response = await request(port, '/api/bridge/pairing/code', {
    method: 'POST',
    headers: AUTH,
  });
  expect(response.status).toBe(201);
  return (response.body as { formattedCode: string }).formattedCode;
};

describe('远程扩展配对接入', () => {
  it('完成配对、凭证交换、重连与信封内 JSON-RPC', async () => {
    const harness = await startBridgeHarness();
    try {
      const nonce = await issueNonce(harness.port);
      const code = await createCode(harness.port);
      const client = await pairClient({
        port: harness.port,
        nonce,
        code,
        origin: ORIGIN,
        browser: 'chromium',
        extensionId: EXTENSION_ID,
        installationId: INSTALLATION_ID,
      });
      const initialized = await sendRequest(
        client,
        1,
        'yuna/initialize',
        { protocolVersion: '1.0' },
      );
      expect(initialized.result).toMatchObject({
        server: { name: 'yuna-download' },
      });
      const tasks = await sendRequest(client, 2, 'task/list', {
        status: 'all',
      });
      expect(
        (tasks.result as { tasks: Array<{ id: string }> }).tasks[0]?.id,
      ).toBe('0123456789abcdef');
      client.ws.close();
      await new Promise<void>((resolve) => client.ws.once('close', () => resolve()));

      const reconnect = await reconnectClient({
        port: harness.port,
        origin: ORIGIN,
        browser: 'chromium',
        instanceId: client.instanceId,
        credentialId: client.credential.credentialId,
        mutualKey: client.credential.mutualKey,
      });
      const stats = await sendRequest(reconnect, 3, 'stats/get', {});
      expect(stats.result).toMatchObject({ downloadSpeed: 1024 });
      reconnect.ws.terminate();
      client.ws.terminate();
    } finally {
      await harness.stop();
    }
  });

  it('拒绝 nonce 重放', async () => {
    const harness = await startBridgeHarness();
    try {
      const nonce = await issueNonce(harness.port);
      const ws = await openBridgeSocket({
        port: harness.port,
        path: `/bridge/pair?nonce=${nonce}`,
        origin: ORIGIN,
      });
      ws.terminate();
      await expect(
        rejectBridgeSocket({
          port: harness.port,
          path: `/bridge/pair?nonce=${nonce}`,
          origin: ORIGIN,
        }),
      ).resolves.toBe(401);
    } finally {
      await harness.stop();
    }
  });

  it('拒绝缺少子协议的连接', async () => {
    const harness = await startBridgeHarness();
    try {
      const nonce = await issueNonce(harness.port);
      await expect(
        rejectBridgeSocket({
          port: harness.port,
          path: `/bridge/pair?nonce=${nonce}`,
          origin: ORIGIN,
          offerProtocol: false,
        }),
      ).resolves.toBe(400);
    } finally {
      await harness.stop();
    }
  });

  it('拒绝非扩展来源与不匹配 Host', async () => {
    const harness = await startBridgeHarness();
    try {
      const nonce = await issueNonce(harness.port);
      await expect(
        rejectBridgeSocket({
          port: harness.port,
          path: `/bridge/pair?nonce=${nonce}`,
          origin: 'https://evil.example',
        }),
      ).resolves.toBe(403);
      const nextNonce = await issueNonce(harness.port);
      await expect(
        rejectBridgeSocket({
          port: harness.port,
          path: `/bridge/pair?nonce=${nextNonce}`,
          origin: ORIGIN,
          headers: { host: 'evil.example' },
        }),
      ).resolves.toBe(403);
    } finally {
      await harness.stop();
    }
  });

  it('错误配对码返回统一错误码', async () => {
    const harness = await startBridgeHarness();
    try {
      const nonce = await issueNonce(harness.port);
      await createCode(harness.port);
      await expect(
        pairClient({
          port: harness.port,
          nonce,
          code: 'ZZZZZZZZ',
          origin: ORIGIN,
          browser: 'chromium',
          extensionId: EXTENSION_ID,
          installationId: INSTALLATION_ID,
        }),
      ).rejects.toThrow();
    } finally {
      await harness.stop();
    }
  });

  it('拒绝与来源不一致的扩展 ID', async () => {
    const harness = await startBridgeHarness();
    try {
      const nonce = await issueNonce(harness.port);
      await createCode(harness.port);
      const { ws, queue } = await openBridgeClientSocket({
        port: harness.port,
        path: `/bridge/pair?nonce=${nonce}`,
        origin: ORIGIN,
      });
      ws.send(
        JSON.stringify({
          type: 'pairHello',
          protocolVersion: 1,
          browser: 'chromium',
          claimedExtensionId: 'b'.repeat(32),
          clientInstallationId: INSTALLATION_ID,
        }),
      );
      await expect(readPairErrorCode(queue)).resolves.toBe('protocolViolation');
      ws.terminate();

      // 旧 Firefox 客户端提交清单别名而非来源 UUID 时同样拒绝
      const firefoxNonce = await issueNonce(harness.port);
      const firefox = await openBridgeClientSocket({
        port: harness.port,
        path: `/bridge/pair?nonce=${firefoxNonce}`,
        origin: FIREFOX_ORIGIN,
      });
      firefox.ws.send(
        JSON.stringify({
          type: 'pairHello',
          protocolVersion: 1,
          browser: 'firefox',
          claimedExtensionId: 'download-bridge@yuna.local',
          clientInstallationId: INSTALLATION_ID,
        }),
      );
      await expect(readPairErrorCode(firefox.queue)).resolves.toBe(
        'protocolViolation',
      );
      firefox.ws.terminate();
    } finally {
      await harness.stop();
    }
  });

  it('接受绑定 UUID 来源的 Firefox 身份', async () => {
    const harness = await startBridgeHarness();
    try {
      const nonce = await issueNonce(harness.port);
      const code = await createCode(harness.port);
      const client = await pairClient({
        port: harness.port,
        nonce,
        code,
        origin: FIREFOX_ORIGIN,
        browser: 'firefox',
        extensionId: FIREFOX_ID,
        installationId: INSTALLATION_ID,
      });
      const initialized = await sendRequest(client, 1, 'yuna/initialize', {
        protocolVersion: '1.0',
      });
      expect(initialized.result).toMatchObject({
        server: { name: 'yuna-download' },
      });
      client.ws.terminate();
    } finally {
      await harness.stop();
    }
  });
});
