import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PairingService } from '../pairingService';
import { TrustedClientStore } from '../tokenStore';
import {
  formatPairingCode,
  generatePairingCode,
  normalizePairingCode,
} from '../pairingCode';
import { PAIRING_TTL_MS } from '../constants';

/** 临时目录 */
let tempDir = '';

/** 创建测试存储 */
const createStore = async (): Promise<TrustedClientStore> => {
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'download-bridge-'));
  const store = new TrustedClientStore({
    filePath: path.join(tempDir, 'clients.json'),
    createId: () => 'client-1',
    createToken: () => 'token-value-1234567890123456789012345',
  });
  await store.load();
  return store;
};

describe('配对码', () => {
  it('生成 8 位 Crockford 配对码并规范化输入', () => {
    const code = generatePairingCode(() => Buffer.from([0xff, 0x00, 0x12, 0x34, 0x56]));
    expect(code).toHaveLength(8);
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
    expect(normalizePairingCode('abcd-2345')).toBe('ABCD2345');
    expect(normalizePairingCode('OIL')).toBeNull();
    expect(formatPairingCode('ABCD2345')).toBe('ABCD-2345');
  });
});

describe('PairingService', () => {
  afterEach(async () => {
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true });
      tempDir = '';
    }
  });

  it('拒绝错误配对码并限制尝试次数', async () => {
    const store = await createStore();
    const service = new PairingService({
      store,
      generateCode: () => 'ABCD2345',
      createPairId: () => 'pair-1',
    });
    const created = service.createPairing();
    expect(created.formattedCode).toBe('ABCD-2345');

    for (let attempt = 0; attempt < 4; attempt += 1) {
      expect(() =>
        service.submitPairRequest({
          code: 'AAAA2222',
          browser: 'chromium',
          extensionId: 'a'.repeat(32),
          installationId: 'install-0001',
          origin: `chrome-extension://${'a'.repeat(32)}`,
        }),
      ).toThrow('配对码不正确');
    }
    expect(() =>
      service.submitPairRequest({
        code: 'AAAA2222',
        browser: 'chromium',
        extensionId: 'a'.repeat(32),
        installationId: 'install-0001',
        origin: `chrome-extension://${'a'.repeat(32)}`,
      }),
    ).toThrow('配对码错误次数过多');
    const status = await service.getAppStatus('pair-1');
    expect(status?.status).toBe('failed');
    expect(status?.reason).toBe('too-many-attempts');
  });

  it('批准后一次性下发令牌并支持撤销', async () => {
    const store = await createStore();
    const service = new PairingService({
      store,
      generateCode: () => 'ABCD2345',
      createPairId: () => 'pair-1',
    });
    service.createPairing();
    const submitted = service.submitPairRequest({
      code: 'abcd-2345',
      browser: 'chromium',
      extensionId: 'a'.repeat(32),
      installationId: 'install-0001',
      origin: `chrome-extension://${'a'.repeat(32)}`,
    });
    expect(submitted.status).toBe('awaiting-confirmation');

    const approved = await service.decide('pair-1', true);
    expect(approved.status).toBe('approved');
    expect(approved.client?.id).toBe('client-1');

    const firstPoll = await service.pollPair('pair-1', {
      extensionId: 'a'.repeat(32),
      installationId: 'install-0001',
    });
    expect(firstPoll.token).toBe('token-value-1234567890123456789012345');
    const secondPoll = await service.pollPair('pair-1', {
      extensionId: 'a'.repeat(32),
      installationId: 'install-0001',
    });
    expect(secondPoll.token).toBeUndefined();

    expect(store.list()).toHaveLength(1);
    expect(await service.revokeClient('client-1')).toBe(true);
    expect(store.list()).toHaveLength(0);
    expect(store.findByToken('token-value-1234567890123456789012345')).toBeUndefined();
  });

  it('拒绝与请求身份不一致的轮询', async () => {
    const store = await createStore();
    const service = new PairingService({
      store,
      generateCode: () => 'ABCD2345',
      createPairId: () => 'pair-1',
    });
    service.createPairing();
    service.submitPairRequest({
      code: 'ABCD2345',
      browser: 'chromium',
      extensionId: 'a'.repeat(32),
      installationId: 'install-0001',
      origin: `chrome-extension://${'a'.repeat(32)}`,
    });
    await expect(
      service.pollPair('pair-1', {
        extensionId: 'a'.repeat(32),
        installationId: 'install-9999',
      }),
    ).rejects.toThrow('配对请求身份不匹配');
  });

  it('记录配对来源与客户端信息', async () => {
    const store = await createStore();
    const service = new PairingService({
      store,
      generateCode: () => 'ABCD2345',
      createPairId: () => 'pair-1',
    });
    service.createPairing();
    service.submitPairRequest({
      code: 'ABCD2345',
      browser: 'chromium',
      extensionId: 'a'.repeat(32),
      installationId: 'install-0001',
      origin: `chrome-extension://${'a'.repeat(32)}`,
      client: { userAgent: 'Chrome/120' },
    });
    const status = await service.getAppStatus('pair-1');
    expect(status?.request?.extensionId).toBe('a'.repeat(32));
    expect(status?.request?.origin).toBe(
      `chrome-extension://${'a'.repeat(32)}`,
    );
    expect(status?.request?.client?.userAgent).toBe('Chrome/120');
  });

  it('拒绝不在受信列表的扩展并允许受信扩展批准', async () => {
    const store = await createStore();
    const service = new PairingService({
      store,
      generateCode: () => 'ABCD2345',
      createPairId: () => 'pair-1',
      trustedExtensionIds: ['a'.repeat(32)],
    });
    service.createPairing();
    expect(() =>
      service.submitPairRequest({
        code: 'ABCD2345',
        browser: 'chromium',
        extensionId: 'b'.repeat(32),
        installationId: 'install-0001',
        origin: `chrome-extension://${'b'.repeat(32)}`,
      }),
    ).toThrow('扩展 ID 不在受信列表');
    service.submitPairRequest({
      code: 'ABCD2345',
      browser: 'chromium',
      extensionId: 'a'.repeat(32),
      installationId: 'install-0001',
      origin: `chrome-extension://${'a'.repeat(32)}`,
    });
    const approved = await service.decide('pair-1', true);
    expect(approved.status).toBe('approved');
    expect(approved.client?.extensionId).toBe('a'.repeat(32));
  });

  it('超时后标记过期', async () => {
    const store = await createStore();
    let now = 1_000;
    const service = new PairingService({
      store,
      now: () => now,
      generateCode: () => 'ABCD2345',
      createPairId: () => 'pair-1',
    });
    service.createPairing();
    now += PAIRING_TTL_MS + 1;
    const status = await service.getAppStatus('pair-1');
    expect(status?.status).toBe('expired');
    expect(status?.reason).toBe('timeout');
  });
});
