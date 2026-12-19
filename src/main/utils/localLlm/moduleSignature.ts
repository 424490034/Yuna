/**
 * 本地 LLM 模块清单的 Ed25519 分离签名校验。
 *
 * 可信公钥由调用方按 keyId 注入：值可以是 PEM（SPKI）文本、SPKI DER 的 base64 文本，
 * 或直接传入 SPKI DER 的 Uint8Array。签名覆盖清单文件的原始字节。
 */

import { createPublicKey, verify } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import {
  LOCAL_LLM_FAULT_CODES,
  createLocalLlmFault,
  type LocalLlmDiagnosticDetail,
  type LocalLlmFaultCode,
  type LocalLlmManifestSignature,
  type LocalLlmResult,
} from '../../../shared/localLlm/contracts';
import { localLlmManifestSignatureSchema } from '../../../shared/localLlm/validation';

// 单个可信公钥的取值类型
export type LocalLlmTrustedPublicKey = string | Uint8Array;

// 可信公钥表：keyId 到公钥的映射
export type LocalLlmTrustedPublicKeys = Readonly<
  Record<string, LocalLlmTrustedPublicKey>
>;

// 验签所需的输入
export interface VerifyLocalLlmManifestSignatureInput {
  // 清单文件的原始字节
  manifestBytes: Uint8Array;
  // 签名文件的文本内容
  signatureText: string;
  // 宿主注入的可信公钥表
  trustedPublicKeys: LocalLlmTrustedPublicKeys;
}

// 构造带安全诊断详情的失败结果
function signatureFailure<T>(
  code: LocalLlmFaultCode,
  detail: LocalLlmDiagnosticDetail | null = null,
): LocalLlmResult<T> {
  return { ok: false, fault: createLocalLlmFault({ code, detail }) };
}

// 解析签名文件文本，校验结构、算法与 base64 签名长度
export function parseLocalLlmManifestSignature(
  text: string,
): LocalLlmResult<LocalLlmManifestSignature> {
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(text);
  } catch {
    return signatureFailure(
      LOCAL_LLM_FAULT_CODES.moduleManifestSignatureInvalid,
      {
        reason: 'invalid_signature_json',
      },
    );
  }
  const parsed = localLlmManifestSignatureSchema.safeParse(parsedJson);
  if (!parsed.success) {
    return signatureFailure(
      LOCAL_LLM_FAULT_CODES.moduleManifestSignatureInvalid,
      {
        reason: 'invalid_signature_shape',
      },
    );
  }
  // Ed25519 原始签名固定为 64 字节，同时要求 base64 编码可逆
  const signatureBytes = Buffer.from(parsed.data.signature, 'base64');
  if (
    signatureBytes.length !== 64 ||
    signatureBytes.toString('base64') !== parsed.data.signature
  ) {
    return signatureFailure(
      LOCAL_LLM_FAULT_CODES.moduleManifestSignatureInvalid,
      {
        reason: 'invalid_signature_length',
      },
    );
  }
  return { ok: true, value: parsed.data };
}

// 把注入的公钥文本或字节解析为 Ed25519 公钥对象，非法时返回 null
function readPublicKeyObject(
  value: LocalLlmTrustedPublicKey,
): KeyObject | null {
  try {
    const pemCandidate =
      typeof value === 'string'
        ? value.trim()
        : Buffer.from(value).toString('utf8').trim();
    let keyObject: KeyObject;
    if (pemCandidate.startsWith('-----BEGIN')) {
      keyObject = createPublicKey({ key: pemCandidate, format: 'pem' });
    } else if (typeof value === 'string') {
      // 兼容去掉空白后仍满足标准 base64 的 SPKI DER 文本
      const compact = value.replace(/\s+/g, '');
      if (compact.length === 0) {
        return null;
      }
      const derBytes = Buffer.from(compact, 'base64');
      if (derBytes.length === 0 || derBytes.toString('base64') !== compact) {
        return null;
      }
      keyObject = createPublicKey({
        key: derBytes,
        format: 'der',
        type: 'spki',
      });
    } else {
      const derBytes = Buffer.from(value);
      if (derBytes.length === 0) {
        return null;
      }
      keyObject = createPublicKey({
        key: derBytes,
        format: 'der',
        type: 'spki',
      });
    }
    return keyObject.asymmetricKeyType === 'ed25519' ? keyObject : null;
  } catch {
    return null;
  }
}

// 校验清单签名的 keyId 可信性与 Ed25519 签名字节
export function verifyLocalLlmManifestSignature(
  input: VerifyLocalLlmManifestSignatureInput,
): LocalLlmResult<LocalLlmManifestSignature> {
  if (
    !(input.manifestBytes instanceof Uint8Array) ||
    typeof input.signatureText !== 'string'
  ) {
    return signatureFailure(
      LOCAL_LLM_FAULT_CODES.moduleManifestSignatureInvalid,
      {
        reason: 'invalid_signature_input',
      },
    );
  }
  const parsed = parseLocalLlmManifestSignature(input.signatureText);
  if (!parsed.ok) {
    return parsed;
  }
  const signature = parsed.value;
  const trustedPublicKeys = input.trustedPublicKeys;
  if (
    trustedPublicKeys === null ||
    typeof trustedPublicKeys !== 'object' ||
    !Object.hasOwn(trustedPublicKeys, signature.keyId)
  ) {
    return signatureFailure(LOCAL_LLM_FAULT_CODES.moduleManifestKeyUntrusted, {
      key_id: signature.keyId,
    });
  }
  const publicKeyValue = trustedPublicKeys[signature.keyId];
  if (publicKeyValue === undefined) {
    return signatureFailure(LOCAL_LLM_FAULT_CODES.moduleManifestKeyUntrusted, {
      key_id: signature.keyId,
    });
  }
  const keyObject = readPublicKeyObject(publicKeyValue);
  if (keyObject === null) {
    return signatureFailure(LOCAL_LLM_FAULT_CODES.moduleManifestKeyUntrusted, {
      key_id: signature.keyId,
      reason: 'public_key_invalid',
    });
  }
  // 验签失败或底层抛出异常都只返回稳定故障码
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
    return signatureFailure(
      LOCAL_LLM_FAULT_CODES.moduleManifestSignatureInvalid,
      {
        reason: 'signature_mismatch',
      },
    );
  }
  return { ok: true, value: signature };
}
