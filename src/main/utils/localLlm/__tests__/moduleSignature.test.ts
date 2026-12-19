/**
 * 本地 LLM 模块 Ed25519 分离签名测试。
 *
 * @jest-environment node
 */

import { generateKeyPairSync, sign } from 'node:crypto';
import {
  LOCAL_LLM_FAULT_CODES,
  type LocalLlmManifestSignature,
} from '../../../../shared/localLlm/contracts';
import {
  parseLocalLlmManifestSignature,
  verifyLocalLlmManifestSignature,
  type LocalLlmTrustedPublicKey,
  type LocalLlmTrustedPublicKeys,
} from '../moduleSignature';
import { createTestModuleKey, sha256Hex } from './helpers/moduleFixture';

// 测试使用的清单原始字节
const MANIFEST_BYTES = Buffer.from(
  '{\n  "moduleId": "test.local-llm"\n}\n',
  'utf8',
);

// 创建一份有效签名文本
function createSignatureText(
  keyId: string,
  privateKey: Parameters<typeof sign>[2],
): string {
  const signature: LocalLlmManifestSignature = {
    algorithm: 'ed25519',
    keyId,
    signature: sign(null, MANIFEST_BYTES, privateKey).toString('base64'),
  };
  return JSON.stringify(signature);
}

describe('moduleSignature', () => {
  // 使用测试专用密钥生成签名与可信公钥表
  const key = createTestModuleKey('trusted-key');
  // 另一组密钥用于构造不可信签名
  const otherKey = createTestModuleKey('other-key');
  // 有效签名文本
  const validSignatureText = createSignatureText(key.keyId, key.privateKey);
  // 以 PEM 形式注入可信公钥
  const trustedPemKeys: LocalLlmTrustedPublicKeys = {
    [key.keyId]: key.publicKeyPem,
  };

  it('接受 PEM、SPKI DER base64 与 SPKI DER 字节三种公钥注入形式', () => {
    const derBytes = Buffer.from(key.publicKeyBase64, 'base64');
    const keyForms: LocalLlmTrustedPublicKey[] = [
      key.publicKeyPem,
      key.publicKeyBase64,
      derBytes,
    ];
    for (const publicKey of keyForms) {
      const result = verifyLocalLlmManifestSignature({
        manifestBytes: MANIFEST_BYTES,
        signatureText: validSignatureText,
        trustedPublicKeys: { [key.keyId]: publicKey },
      });
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.keyId).toBe(key.keyId);
        expect(result.value.algorithm).toBe('ed25519');
      }
    }
  });

  it('解析签名文本并拒绝结构不合法的签名文件', () => {
    const valid = parseLocalLlmManifestSignature(validSignatureText);
    expect(valid.ok).toBe(true);
    const invalidTexts = [
      'not-json',
      JSON.stringify({ algorithm: 'rsa', keyId: 'k', signature: 'AAAA' }),
      JSON.stringify({ algorithm: 'ed25519', keyId: '', signature: 'AAAA' }),
      JSON.stringify({
        algorithm: 'ed25519',
        keyId: 'k',
        signature: 'not base64',
      }),
      JSON.stringify({
        algorithm: 'ed25519',
        keyId: 'k',
        signature: 'AAAA',
        extra: true,
      }),
    ];
    for (const text of invalidTexts) {
      const parsed = parseLocalLlmManifestSignature(text);
      expect(parsed.ok).toBe(false);
      if (!parsed.ok) {
        expect(parsed.fault.code).toBe(
          LOCAL_LLM_FAULT_CODES.moduleManifestSignatureInvalid,
        );
      }
    }
  });

  it('拒绝长度不是 64 字节的 Ed25519 签名', () => {
    const shortSignature = JSON.stringify({
      algorithm: 'ed25519',
      keyId: key.keyId,
      signature: Buffer.alloc(32, 1).toString('base64'),
    });
    const result = verifyLocalLlmManifestSignature({
      manifestBytes: MANIFEST_BYTES,
      signatureText: shortSignature,
      trustedPublicKeys: trustedPemKeys,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fault.code).toBe(
        LOCAL_LLM_FAULT_CODES.moduleManifestSignatureInvalid,
      );
    }
  });

  it('keyId 未知或原型链同名键都被视为不可信公钥', () => {
    const unknownSignature = createSignatureText('unknown-key', key.privateKey);
    const inheritedSignature = createSignatureText('toString', key.privateKey);
    for (const text of [unknownSignature, inheritedSignature]) {
      const result = verifyLocalLlmManifestSignature({
        manifestBytes: MANIFEST_BYTES,
        signatureText: text,
        trustedPublicKeys: trustedPemKeys,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.fault.code).toBe(
          LOCAL_LLM_FAULT_CODES.moduleManifestKeyUntrusted,
        );
      }
    }
  });

  it('可信公钥非法或不是 Ed25519 时视为不可信公钥', () => {
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const rsaPem = rsa.publicKey.export({ type: 'spki', format: 'pem' });
    const invalidKeys: LocalLlmTrustedPublicKey[] = [
      'not-a-public-key',
      typeof rsaPem === 'string' ? rsaPem : rsaPem.toString('utf8'),
    ];
    for (const invalidKey of invalidKeys) {
      const result = verifyLocalLlmManifestSignature({
        manifestBytes: MANIFEST_BYTES,
        signatureText: validSignatureText,
        trustedPublicKeys: { [key.keyId]: invalidKey },
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.fault.code).toBe(
          LOCAL_LLM_FAULT_CODES.moduleManifestKeyUntrusted,
        );
      }
    }
  });

  it('签名被篡改或使用其他私钥签名时验签失败', () => {
    const originalBytes = Buffer.from(
      (JSON.parse(validSignatureText) as LocalLlmManifestSignature).signature,
      'base64',
    );
    // 翻转签名中的一个字节
    const tamperedBytes = Buffer.from(originalBytes);
    tamperedBytes[0] ^= 0x01;
    const tamperedText = JSON.stringify({
      algorithm: 'ed25519',
      keyId: key.keyId,
      signature: tamperedBytes.toString('base64'),
    });
    const wrongSignerText = createSignatureText(key.keyId, otherKey.privateKey);
    for (const text of [tamperedText, wrongSignerText]) {
      const result = verifyLocalLlmManifestSignature({
        manifestBytes: MANIFEST_BYTES,
        signatureText: text,
        trustedPublicKeys: trustedPemKeys,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.fault.code).toBe(
          LOCAL_LLM_FAULT_CODES.moduleManifestSignatureInvalid,
        );
      }
    }
  });

  it('清单原始字节变化一个字节即验签失败，空白变化同样失败', () => {
    // 在末尾追加一个空白字节，签名明文随之变化
    const withExtraByte = Buffer.concat([MANIFEST_BYTES, Buffer.from(' ')]);
    const withExtraByteResult = verifyLocalLlmManifestSignature({
      manifestBytes: withExtraByte,
      signatureText: validSignatureText,
      trustedPublicKeys: trustedPemKeys,
    });
    expect(withExtraByteResult.ok).toBe(false);
    if (!withExtraByteResult.ok) {
      expect(withExtraByteResult.fault.code).toBe(
        LOCAL_LLM_FAULT_CODES.moduleManifestSignatureInvalid,
      );
    }
    // 修改 JSON 内部的一个缩进字节
    const withNewWhitespace = Buffer.from(
      MANIFEST_BYTES.toString('utf8').replace('\n  ', '\n   '),
      'utf8',
    );
    expect(sha256Hex(withNewWhitespace)).not.toBe(sha256Hex(MANIFEST_BYTES));
    const whitespaceResult = verifyLocalLlmManifestSignature({
      manifestBytes: withNewWhitespace,
      signatureText: validSignatureText,
      trustedPublicKeys: trustedPemKeys,
    });
    expect(whitespaceResult.ok).toBe(false);
    if (!whitespaceResult.ok) {
      expect(whitespaceResult.fault.code).toBe(
        LOCAL_LLM_FAULT_CODES.moduleManifestSignatureInvalid,
      );
    }
  });
});
