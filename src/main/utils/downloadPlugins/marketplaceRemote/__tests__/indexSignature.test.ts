/**
 * @jest-environment node
 */
import { generateKeyPairSync, sign } from 'node:crypto';
import type { TrustedPluginKey } from '../../external/signature';
import {
  buildMarketplaceIndexSignatureUrl,
  parseMarketplaceIndexSignature,
  verifyMarketplaceIndexSignature,
} from '../indexSignature';

/** 生成测试密钥 */
const createKeyPair = (): {
  keyId: string;
  publicKey: string;
  privateKey: string;
} => {
  const pair = generateKeyPairSync('ed25519');
  return {
    keyId: 'market-key',
    publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    privateKey: pair.privateKey
      .export({ type: 'pkcs8', format: 'pem' })
      .toString(),
  };
};

/** 创建签名文件 */
const createSignature = (
  keyId: string,
  privateKey: string,
  raw: Buffer,
) => ({
  version: 1 as const,
  algorithm: 'ed25519' as const,
  keyId,
  signature: sign(null, raw, privateKey).toString('base64'),
});

describe('远程市场索引签名', () => {
  const keys = createKeyPair();
  const trustedKeys: TrustedPluginKey[] = [
    { keyId: keys.keyId, publicKey: keys.publicKey },
  ];
  const raw = Buffer.from(
    JSON.stringify({ schemaVersion: 1, sequence: 2, plugins: [] }),
    'utf8',
  );

  it('有效签名通过校验', () => {
    const signature = parseMarketplaceIndexSignature(
      createSignature(keys.keyId, keys.privateKey, raw),
    );
    const result = verifyMarketplaceIndexSignature({
      raw,
      signature,
      trustedKeys,
    });
    expect(result).toEqual({ status: 'verified', keyId: keys.keyId });
  });

  it('内容被篡改时签名无效', () => {
    const signature = parseMarketplaceIndexSignature(
      createSignature(keys.keyId, keys.privateKey, raw),
    );
    const result = verifyMarketplaceIndexSignature({
      raw: Buffer.from(`${raw.toString()} `, 'utf8'),
      signature,
      trustedKeys,
    });
    expect(result.status).toBe('invalid');
  });

  it('签名缺失时返回 missing', () => {
    expect(
      verifyMarketplaceIndexSignature({ raw, signature: null, trustedKeys })
        .status,
    ).toBe('missing');
  });

  it('未知密钥返回 untrusted', () => {
    const signature = parseMarketplaceIndexSignature(
      createSignature(keys.keyId, keys.privateKey, raw),
    );
    expect(
      verifyMarketplaceIndexSignature({
        raw,
        signature,
        trustedKeys: [],
      }).status,
    ).toBe('untrusted');
  });

  it('撤销密钥后索引签名拒绝', () => {
    const signature = parseMarketplaceIndexSignature(
      createSignature(keys.keyId, keys.privateKey, raw),
    );
    const result = verifyMarketplaceIndexSignature({
      raw,
      signature,
      trustedKeys: [
        {
          keyId: keys.keyId,
          publicKey: keys.publicKey,
          revokedAt: '2025-01-01T00:00:00.000Z',
        },
      ],
      now: Date.parse('2025-06-01T00:00:00.000Z'),
    });
    expect(result.status).toBe('revoked');
  });

  it('派生签名文件地址', () => {
    expect(
      buildMarketplaceIndexSignatureUrl('https://example.com/index.json'),
    ).toBe('https://example.com/index.json.sig');
  });
});
