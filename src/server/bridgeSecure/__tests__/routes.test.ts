/**
 * @jest-environment node
 */
import { request, startHarness } from '../../__tests__/helpers/serverHarness';

jest.setTimeout(30_000);
import { startBridgeHarness } from './helpers/bridgeHarness';
import { pairClient } from './helpers/bridgeClient';

/** 操作员请求头 */
const AUTH = { authorization: 'Bearer secret-token' };
/** 测试扩展来源 */
const ORIGIN = 'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
/** 测试扩展标识 */
const EXTENSION_ID = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

/** 申请 nonce */
const issueNonce = async (port: number): Promise<string> => {
  const response = await request(port, '/bridge/nonce', {
    method: 'POST',
    headers: { 'x-yuna-bridge': '1' },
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

describe('远程扩展桥路由', () => {
  it('公开发现与 nonce 接口不泄露敏感信息', async () => {
    const harness = await startBridgeHarness();
    try {
      const discovery = await request(harness.port, '/bridge/discovery');
      expect(discovery.status).toBe(200);
      expect(discovery.body).toMatchObject({
        runtime: 'server',
        bridge: {
          protocol: 'yuna-bridge.v1',
          attestation: { enabled: false, required: false },
        },
      });
      const serializedDiscovery = JSON.stringify(discovery.body);
      expect(serializedDiscovery).not.toContain('mutualKey');
      expect(serializedDiscovery).not.toContain('pairingCode');

      const missingHeader = await request(harness.port, '/bridge/nonce', {
        method: 'POST',
      });
      expect(missingHeader.status).toBe(400);

      const nonce = await issueNonce(harness.port);
      expect(nonce).toMatch(/^[A-Za-z0-9_-]{22}$/);
    } finally {
      await harness.stop();
    }
  });

  it('操作员可查询状态、创建配对码、列出并撤销凭证', async () => {
    const harness = await startBridgeHarness();
    try {
      const status = await request(harness.port, '/api/bridge/status', {
        headers: AUTH,
      });
      expect(status.status).toBe(200);
      expect(status.body).toMatchObject({
        enabled: true,
        credentials: 0,
        pendingPairingCodes: 0,
        attestation: { enabled: false, required: false, algorithms: [] },
      });

      const code = await createCode(harness.port);
      const afterCode = await request(harness.port, '/api/bridge/status', {
        headers: AUTH,
      });
      expect(afterCode.body).toMatchObject({ pendingPairingCodes: 1 });
      expect(JSON.stringify(afterCode.body)).not.toContain(code);

      const nonce = await issueNonce(harness.port);
      const paired = await pairClient({
        port: harness.port,
        nonce,
        code,
        origin: ORIGIN,
        browser: 'chromium',
        extensionId: EXTENSION_ID,
        installationId: 'install-routes',
      });

      const listed = await request(harness.port, '/api/bridge/credentials', {
        headers: AUTH,
      });
      const credentials = (
        listed.body as {
          credentials: Array<{ credentialId: string; state: string }>;
        }
      ).credentials;
      expect(credentials).toHaveLength(1);
      expect(credentials[0]?.state).toBe('committed');
      expect(JSON.stringify(listed.body)).not.toContain('mutualKey');

      const credentialId = credentials[0]?.credentialId ?? '';
      const removed = await request(
        harness.port,
        `/api/bridge/credentials/${credentialId}`,
        { method: 'DELETE', headers: AUTH },
      );
      expect(removed.status).toBe(200);
      const empty = await request(harness.port, '/api/bridge/credentials', {
        headers: AUTH,
      });
      expect((empty.body as { credentials: unknown[] }).credentials).toHaveLength(
        0,
      );
      paired.ws.terminate();
    } finally {
      await harness.stop();
    }
  });

  it('关闭远程扩展时所有桥路由返回 404', async () => {
    const harness = await startHarness();
    try {
      const discovery = await request(harness.port, '/bridge/discovery');
      expect(discovery.status).toBe(404);
      const status = await request(harness.port, '/api/bridge/status', {
        headers: AUTH,
      });
      expect(status.status).toBe(404);
    } finally {
      await new Promise<void>((resolve) => harness.server.close(() => resolve()));
    }
  });
});
