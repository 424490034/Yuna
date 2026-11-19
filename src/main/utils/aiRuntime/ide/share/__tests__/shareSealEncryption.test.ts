/**
 * 分享密封包 AES-GCM 加密单测
 *
 * @jest-environment node
 */

import {
  openSharePackage,
  sealSharePackage,
  SHARE_PACKAGE_MAGIC,
  SharePackageError,
} from '../shareSealCore';
import type { ShareSnapshot } from '../shareTypes';
import { createSampleSnapshot } from './helpers/shareFixtures';

/** 捕获分享包错误 */
function captureError(run: () => unknown): SharePackageError {
  try {
    run();
  } catch (error) {
    if (error instanceof SharePackageError) return error;
    throw error;
  }
  throw new Error('预期抛出 SharePackageError');
}

describe('分享包 AES-GCM 加密', () => {
  it('口令加密往返一致且密文不含明文', () => {
    const snapshot = createSampleSnapshot();
    const sealed = sealSharePackage(snapshot, { passphrase: '正确口令' });

    expect(sealed.encrypted).toBe(true);
    expect(sealed.text.split('\n')[0]).toBe(`${SHARE_PACKAGE_MAGIC}/2`);
    expect(sealed.text).not.toContain('排查登录问题');
    expect(sealed.text).not.toContain('super-secret-value');

    const opened = openSharePackage(sealed.text, { passphrase: '正确口令' });
    expect(opened.encrypted).toBe(true);
    expect(opened.snapshot).toEqual(snapshot);
  });

  it('缺少口令拒绝导入', () => {
    const sealed = sealSharePackage(createSampleSnapshot(), { passphrase: 'p' });
    const error = captureError(() => openSharePackage(sealed.text));

    expect(error.code).toBe('MISSING_PASSPHRASE');
    expect(error.message).toContain('口令');
  });

  it('错误口令解密失败', () => {
    const sealed = sealSharePackage(createSampleSnapshot(), { passphrase: 'p' });
    const error = captureError(() => openSharePackage(sealed.text, { passphrase: 'wrong' }));

    expect(error.code).toBe('DECRYPT_FAILED');
    expect(error.message).toContain('解密');
  });

  it('v1 明文包仍可读取', () => {
    const opened = openSharePackage(sealSharePackage(createSampleSnapshot()).text);

    expect(opened.encrypted).toBe(false);
    expect(opened.formatVersion).toBe(1);
  });

  it('加密包同样遵守体积上限', () => {
    const error = captureError(() =>
      sealSharePackage(createSampleSnapshot(), { passphrase: 'p', maxPayloadBytes: 64 }),
    );

    expect(error.code).toBe('PAYLOAD_TOO_LARGE');
  });
});

describe('分享包 opaque 载荷丢弃', () => {
  it('结构化字段逐个保留，opaque 字段不进入包内', () => {
    const snapshot: ShareSnapshot = {
      ...createSampleSnapshot(),
      opaque: { provider: 'opaque-blob' },
      messages: [
        {
          role: 'assistant',
          content: '可见正文',
          providerPayload: '加密推理状态',
          details: { internal: true },
          data: '扩展数据',
          toolArguments: { path: 'C:\\Users\\alice\\a.ts', token: 'secret-value' },
        },
      ],
    };
    const opened = openSharePackage(sealSharePackage(snapshot, { passphrase: 'p' }).text, {
      passphrase: 'p',
    });

    expect(opened.snapshot.opaque).toBeUndefined();
    expect(opened.snapshot.messages[0].providerPayload).toBeUndefined();
    expect(opened.snapshot.messages[0].details).toBeUndefined();
    expect(opened.snapshot.messages[0].data).toBeUndefined();
    expect(opened.snapshot.messages[0].content).toBe('可见正文');
    expect(opened.snapshot.messages[0].toolArguments).toEqual({
      path: 'C:\\Users\\alice\\a.ts',
      token: 'secret-value',
    });
  });
});
