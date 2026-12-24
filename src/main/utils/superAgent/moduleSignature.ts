/**
 * Super Agent 模块清单的 Ed25519 分离签名校验。
 */
import { createPublicKey, verify } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import {
  createSuperAgentFault,
  type SuperAgentFaultCode,
  type SuperAgentManifestSignature,
  type SuperAgentResult,
} from '../../../shared/superAgent/contracts';
import { superAgentManifestSignatureSchema } from '../../../shared/superAgent/validation';

// 可信公钥值
export type SuperAgentTrustedPublicKey = string | Uint8Array;

// 可信公钥表
export type SuperAgentTrustedPublicKeys = Readonly<Record<string, SuperAgentTrustedPublicKey>>;

// 验签输入
export interface VerifySuperAgentManifestSignatureInput {
  manifestBytes: Uint8Array;
  signatureText: string;
  trustedPublicKeys: SuperAgentTrustedPublicKeys;
}

// 构造验签失败
function failure<T>(code: SuperAgentFaultCode, detail: Record<string, string> | null = null): SuperAgentResult<T> {
  return { ok: false, fault: createSuperAgentFault({ code, detail }) };
}

// 解析签名文件并检查 base64 长度
export function parseSuperAgentManifestSignature(
  text: string,
): SuperAgentResult<SuperAgentManifestSignature> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return failure('module_manifest_signature_invalid', { reason: 'invalid_signature_json' });
  }
  const parsed = superAgentManifestSignatureSchema.safeParse(raw);
  if (!parsed.success) {
    return failure('module_manifest_signature_invalid', { reason: 'invalid_signature_shape' });
  }
  const bytes = Buffer.from(parsed.data.signature, 'base64');
  if (bytes.length !== 64 || bytes.toString('base64') !== parsed.data.signature) {
    return failure('module_manifest_signature_invalid', { reason: 'invalid_signature_length' });
  }
  return { ok: true, value: parsed.data };
}

// 读取 Ed25519 公钥对象
function readPublicKey(value: SuperAgentTrustedPublicKey): KeyObject | null {
  try {
    const pem = typeof value === 'string' ? value.trim() : Buffer.from(value).toString('utf8').trim();
    let keyObject: KeyObject;
    if (pem.startsWith('-----BEGIN')) {
      keyObject = createPublicKey({ key: pem, format: 'pem' });
    } else if (typeof value === 'string') {
      const compact = value.replace(/\s+/g, '');
      const der = Buffer.from(compact, 'base64');
      if (der.length === 0 || der.toString('base64') !== compact) {
        return null;
      }
      keyObject = createPublicKey({ key: der, format: 'der', type: 'spki' });
    } else {
      keyObject = createPublicKey({ key: Buffer.from(value), format: 'der', type: 'spki' });
    }
    return keyObject.asymmetricKeyType === 'ed25519' ? keyObject : null;
  } catch {
    return null;
  }
}

// 校验 keyId 可信性与 Ed25519 签名
export function verifySuperAgentManifestSignature(
  input: VerifySuperAgentManifestSignatureInput,
): SuperAgentResult<SuperAgentManifestSignature> {
  if (!(input.manifestBytes instanceof Uint8Array) || typeof input.signatureText !== 'string') {
    return failure('module_manifest_signature_invalid', { reason: 'invalid_signature_input' });
  }
  const parsed = parseSuperAgentManifestSignature(input.signatureText);
  if (!parsed.ok) {
    return parsed;
  }
  const signature = parsed.value;
  const keys = input.trustedPublicKeys;
  if (
    keys === null ||
    typeof keys !== 'object' ||
    !Object.hasOwn(keys, signature.keyId) ||
    keys[signature.keyId] === undefined
  ) {
    return failure('module_manifest_key_untrusted', { key_id: signature.keyId });
  }
  const keyObject = readPublicKey(keys[signature.keyId]);
  if (keyObject === null) {
    return failure('module_manifest_key_untrusted', {
      key_id: signature.keyId,
      reason: 'public_key_invalid',
    });
  }
  let verified = false;
  try {
    verified = verify(
      null,
      input.manifestBytes,
      keyObject,
      Buffer.from(signature.signature, 'base64'),
    );
  } catch {
    verified = false;
  }
  if (!verified) {
    return failure('module_manifest_signature_invalid', { reason: 'signature_mismatch' });
  }
  return { ok: true, value: signature };
}
