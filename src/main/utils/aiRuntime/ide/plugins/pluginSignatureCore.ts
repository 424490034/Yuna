/**
 * pluginSignatureCore — 插件 Ed25519 签名校验与信任门禁（纯逻辑）
 *
 * 口径：
 * - 签名文件为 Ed25519，签名载荷字段顺序固定；
 * - 哈希不符/签名无效/未信任一律拒绝；未签名默认兼容，可显式要求签名；
 * - 允许用户显式确认未信任来源，确认后状态标记为 untrusted。
 */
import { createPublicKey, verify } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { readJsonFile, resolvePluginManifestPathSync } from './pluginFs';
import {
  computePluginDigestSync,
  parsePluginIntegritySpec,
  type PluginSignatureStatus,
  type PluginTrustedKey,
} from './pluginIntegrityCore';

/** 插件签名文件名 */
export const PLUGIN_SIGNATURE_FILE = 'plugin.sig';

/** 插件签名载荷协议版本 */
export const PLUGIN_INTEGRITY_SCHEMA = 'yuna-ide-plugin-signature-v1';

/** 签名文件大小上限（字节） */
const MAX_SIGNATURE_BYTES = 16 * 1024;

/** 密钥标识格式 */
const KEY_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{2,63}$/;

/** 插件签名文件内容 */
export interface PluginSignatureFile {
  /** 文件版本 */
  version: 1;
  /** 签名算法 */
  algorithm: 'ed25519';
  /** 签名密钥标识 */
  keyId: string;
  /** Base64 签名 */
  signature: string;
}

/** 插件签名身份 */
export interface PluginIntegrityIdentity {
  /** 插件标识 */
  id: string;
  /** 插件版本 */
  version: string;
}

/** 完整性校验入参 */
export interface VerifyPluginPackageParams {
  /** 插件目录 */
  pluginDir: string;
  /** 插件签名身份 */
  identity: PluginIntegrityIdentity;
  /** 可信公钥列表 */
  trustedKeys: readonly PluginTrustedKey[];
  /** 市场声明的摘要（sha256） */
  expectedDigest?: string;
  /** 是否允许未信任密钥（用户已确认） */
  allowUntrusted?: boolean;
  /** 是否强制要求签名 */
  requireSignature?: boolean;
}

/** 完整性校验结果 */
export interface PluginIntegrityResult {
  /** 是否允许安装/启用 */
  ok: boolean;
  /** 实际目录摘要 */
  digest: string;
  /** 签名状态 */
  signatureStatus: PluginSignatureStatus;
  /** 命中的密钥标识 */
  keyId?: string;
  /** 错误码（ok=false 时存在） */
  errorCode?: string;
  /** 错误明细 */
  error?: string;
}

/** 解析签名文件（缺失返回 null，格式非法抛错） */
export function readPluginSignatureFile(pluginDir: string): PluginSignatureFile | null {
  const signaturePath = path.join(pluginDir, PLUGIN_SIGNATURE_FILE);
  if (!fs.existsSync(signaturePath) || !fs.statSync(signaturePath).isFile()) {
    return null;
  }
  if (fs.statSync(signaturePath).size > MAX_SIGNATURE_BYTES) {
    throw new Error('plugin.sig 超过大小上限');
  }
  const parsed = readJsonFile<Record<string, unknown>>(signaturePath);
  if (!parsed) {
    throw new Error('plugin.sig 不是合法 JSON');
  }
  if (parsed.version !== 1) {
    throw new Error('plugin.sig 版本不受支持');
  }
  if (parsed.algorithm !== 'ed25519') {
    throw new Error('plugin.sig 签名算法不受支持');
  }
  const keyId = typeof parsed.keyId === 'string' ? parsed.keyId.trim() : '';
  if (!KEY_ID_PATTERN.test(keyId)) {
    throw new Error('plugin.sig keyId 不合法');
  }
  const signature = typeof parsed.signature === 'string' ? parsed.signature.trim() : '';
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(signature) || Buffer.from(signature, 'base64').length !== 64) {
    throw new Error('plugin.sig 签名不合法');
  }
  return { version: 1, algorithm: 'ed25519', keyId, signature };
}

/** 构造签名载荷（字段顺序固定，签名与校验共用） */
export function buildPluginSignaturePayload(params: {
  keyId: string;
  id: string;
  version: string;
  digest: string;
}): string {
  return JSON.stringify({
    schema: PLUGIN_INTEGRITY_SCHEMA,
    keyId: params.keyId,
    id: params.id,
    version: params.version,
    digest: params.digest,
  });
}

/** 读取插件签名身份（清单 id/name 优先，缺省目录名；版本缺省 0.0.0） */
export function readPluginIdentityForIntegrity(pluginDir: string): PluginIntegrityIdentity {
  const manifestPath = resolvePluginManifestPathSync(pluginDir);
  const manifest = manifestPath ? readJsonFile<Record<string, unknown>>(manifestPath) : null;
  const rawId = typeof manifest?.id === 'string' ? manifest.id.trim() : '';
  const rawName = typeof manifest?.name === 'string' ? manifest.name.trim() : '';
  const rawVersion = typeof manifest?.version === 'string' ? manifest.version.trim() : '';
  return {
    id: rawId || rawName || path.basename(path.resolve(pluginDir)),
    version: rawVersion || '0.0.0',
  };
}

/** 构造失败结果 */
function failure(params: {
  digest: string;
  signatureStatus: PluginSignatureStatus;
  errorCode: string;
  keyId?: string;
  error?: string;
}): PluginIntegrityResult {
  return {
    ok: false,
    digest: params.digest,
    signatureStatus: params.signatureStatus,
    ...(params.keyId ? { keyId: params.keyId } : {}),
    errorCode: params.errorCode,
    ...(params.error ? { error: params.error } : {}),
  };
}

/**
 * 校验插件包完整性（摘要 + 签名 + 信任门禁）。
 * @param params 校验入参
 * @returns 校验结果
 */
export function verifyPluginPackageIntegrity(params: VerifyPluginPackageParams): PluginIntegrityResult {
  let digest: string;
  try {
    digest = computePluginDigestSync(params.pluginDir);
  } catch (error) {
    return failure({
      digest: '',
      signatureStatus: 'error',
      errorCode: 'plugin-integrity-error',
      error: error instanceof Error ? error.message : String(error),
    });
  }
  const expected = parsePluginIntegritySpec(params.expectedDigest);
  if (params.expectedDigest !== undefined && !expected) {
    return failure({ digest, signatureStatus: 'error', errorCode: 'plugin-integrity-spec-invalid' });
  }
  if (expected && expected !== digest.toLowerCase()) {
    return failure({ digest, signatureStatus: 'error', errorCode: 'plugin-integrity-hash-mismatch' });
  }
  let signature: PluginSignatureFile | null;
  try {
    signature = readPluginSignatureFile(params.pluginDir);
  } catch (error) {
    return failure({
      digest,
      signatureStatus: 'error',
      errorCode: 'plugin-signature-error',
      error: error instanceof Error ? error.message : String(error),
    });
  }
  if (!signature) {
    if (params.requireSignature === true) {
      return failure({ digest, signatureStatus: 'missing', errorCode: 'plugin-signature-missing' });
    }
    return { ok: true, digest, signatureStatus: 'missing' };
  }
  const trusted = params.trustedKeys.find((key) => key.keyId === signature.keyId);
  if (!trusted) {
    if (params.allowUntrusted === true) {
      return { ok: true, digest, signatureStatus: 'untrusted', keyId: signature.keyId };
    }
    return failure({
      digest,
      signatureStatus: 'untrusted',
      keyId: signature.keyId,
      errorCode: 'plugin-signature-untrusted',
    });
  }
  try {
    const payload = buildPluginSignaturePayload({
      keyId: signature.keyId,
      id: params.identity.id,
      version: params.identity.version,
      digest,
    });
    const valid = verify(
      null,
      Buffer.from(payload),
      createPublicKey(trusted.publicKey),
      Buffer.from(signature.signature, 'base64'),
    );
    if (!valid) {
      return failure({
        digest,
        signatureStatus: 'invalid',
        keyId: signature.keyId,
        errorCode: 'plugin-signature-invalid',
      });
    }
    return { ok: true, digest, signatureStatus: 'verified', keyId: signature.keyId };
  } catch (error) {
    return failure({
      digest,
      signatureStatus: 'error',
      keyId: signature.keyId,
      errorCode: 'plugin-signature-error',
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
