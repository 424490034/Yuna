import { createPublicKey, verify } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import type { DownloadPluginManifest } from '../types';

/** 插件签名文件名 */
export const PLUGIN_SIGNATURE_FILE = 'plugin.sig';

/** 签名载荷协议版本 */
export const PLUGIN_SIGNATURE_SCHEMA = 'yuna-download-plugin-signature-v1';

/** 最大签名文件字节数 */
const MAX_SIGNATURE_BYTES = 16 * 1024;

/** 密钥标识格式 */
const KEY_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{2,63}$/;

/** 签名文件结构 */
export interface PluginSignatureFile {
  /** 签名文件版本 */
  version: 1;
  /** 签名算法 */
  algorithm: 'ed25519';
  /** 可信密钥标识 */
  keyId: string;
  /** Base64 编码签名 */
  signature: string;
}

/** 可信公钥 */
export interface TrustedPluginKey {
  /** 密钥标识 */
  keyId: string;
  /** Ed25519 公钥（PEM） */
  publicKey: string;
}

/** 签名校验状态 */
export type PackageSignatureStatus =
  | 'verified'
  | 'missing'
  | 'invalid'
  | 'untrusted'
  | 'error';

/** 签名校验结果 */
export interface PackageSignatureResult {
  /** 校验状态 */
  status: PackageSignatureStatus;
  /** 签名密钥标识 */
  keyId?: string;
  /** 异常信息 */
  error?: string;
}

/** 签名载荷入参 */
export interface PluginSignaturePayloadInput {
  /** 密钥标识 */
  keyId: string;
  /** 插件标识 */
  id: string;
  /** 插件版本 */
  version: string;
  /** 包摘要 */
  digest: string;
}

/** 判断是否为普通对象 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 读取非空字符串 */
const readString = (value: unknown, field: string): string => {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`签名文件字段 ${field} 必须为非空字符串`);
  }
  return value;
};

/**
 * 构造签名载荷
 * 字段顺序固定，签名与校验双方必须使用同一序列化结果
 * @param input 载荷入参
 * @returns 待签名文本
 */
export const buildPluginSignaturePayload = (
  input: PluginSignaturePayloadInput,
): string =>
  JSON.stringify({
    schema: PLUGIN_SIGNATURE_SCHEMA,
    keyId: input.keyId,
    id: input.id,
    version: input.version,
    digest: input.digest,
  });

/**
 * 解析签名文件
 * @param value 原始 JSON
 * @returns 签名文件
 */
export const parsePluginSignature = (value: unknown): PluginSignatureFile => {
  if (!isRecord(value)) {
    throw new Error('plugin.sig 必须为对象');
  }
  if (value.version !== 1) {
    throw new Error('plugin.sig 版本不受支持');
  }
  if (value.algorithm !== 'ed25519') {
    throw new Error('plugin.sig 签名算法不受支持');
  }
  const keyId = readString(value.keyId, 'keyId');
  if (!KEY_ID_PATTERN.test(keyId)) {
    throw new Error('plugin.sig keyId 不合法');
  }
  const signature = readString(value.signature, 'signature');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(signature)) {
    throw new Error('plugin.sig 签名不是合法 Base64');
  }
  const decoded = Buffer.from(signature, 'base64');
  if (decoded.length !== 64) {
    throw new Error('plugin.sig 签名长度不合法');
  }
  return { version: 1, algorithm: 'ed25519', keyId, signature };
};

/**
 * 读取插件签名文件
 * @param packageDir 插件包目录
 * @returns 签名文件；不存在时返回 null
 */
export const readPluginSignature = (
  packageDir: string,
): PluginSignatureFile | null => {
  const signaturePath = path.join(packageDir, PLUGIN_SIGNATURE_FILE);
  try {
    const stat = statSync(signaturePath);
    if (!stat.isFile()) {
      throw new Error('plugin.sig 不是文件');
    }
    if (stat.size > MAX_SIGNATURE_BYTES) {
      throw new Error('plugin.sig 体积超过限制');
    }
    return parsePluginSignature(
      JSON.parse(readFileSync(signaturePath, 'utf8')) as unknown,
    );
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      (error as { code?: unknown }).code === 'ENOENT'
    ) {
      return null;
    }
    if (error instanceof SyntaxError) {
      throw new Error('plugin.sig 不是合法 JSON');
    }
    throw error;
  }
};

/**
 * 校验签名文件是否由可信密钥签发
 * @param options 校验入参
 * @returns 校验结果
 */
export const verifyPluginSignatureSync = ({
  packageDir,
  manifest,
  digest,
  trustedKeys,
}: {
  /** 插件包目录 */
  packageDir: string;
  /** 插件清单 */
  manifest: Pick<DownloadPluginManifest, 'id' | 'version'>;
  /** 包摘要 */
  digest: string;
  /** 可信公钥 */
  trustedKeys: TrustedPluginKey[];
}): PackageSignatureResult => {
  let signature: PluginSignatureFile | null;
  try {
    signature = readPluginSignature(packageDir);
  } catch (error) {
    return {
      status: 'error',
      error: error instanceof Error ? error.message : String(error),
    };
  }
  if (!signature) {
    return { status: 'missing' };
  }

  const trusted = trustedKeys.find((key) => key.keyId === signature?.keyId);
  if (!trusted) {
    return { status: 'untrusted', keyId: signature.keyId };
  }

  try {
    const payload = buildPluginSignaturePayload({
      keyId: signature.keyId,
      id: manifest.id,
      version: manifest.version,
      digest,
    });
    const valid = verify(
      null,
      Buffer.from(payload),
      createPublicKey(trusted.publicKey),
      Buffer.from(signature.signature, 'base64'),
    );
    return valid
      ? { status: 'verified', keyId: signature.keyId }
      : { status: 'invalid', keyId: signature.keyId };
  } catch (error) {
    return {
      status: 'error',
      keyId: signature.keyId,
      error: error instanceof Error ? error.message : String(error),
    };
  }
};

/**
 * 异步校验插件签名
 * @param options 校验入参
 * @returns 校验结果
 */
export const verifyPluginSignature = async (options: {
  /** 插件包目录 */
  packageDir: string;
  /** 插件清单 */
  manifest: Pick<DownloadPluginManifest, 'id' | 'version'>;
  /** 包摘要 */
  digest: string;
  /** 可信公钥 */
  trustedKeys: TrustedPluginKey[];
}): Promise<PackageSignatureResult> => verifyPluginSignatureSync(options);

/**
 * 解析可信密钥列表
 * @param value 原始 JSON
 * @returns 可信密钥
 */
export const parseTrustedKeys = (value: unknown): TrustedPluginKey[] => {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.keys)) {
    throw new Error('可信密钥文件格式不正确');
  }
  const result: TrustedPluginKey[] = [];
  const seen = new Set<string>();
  value.keys.forEach((item) => {
    if (!isRecord(item)) {
      throw new Error('可信密钥条目必须为对象');
    }
    const keyId = readString(item.keyId, 'keyId');
    if (!KEY_ID_PATTERN.test(keyId)) {
      throw new Error(`可信密钥标识不合法：${keyId}`);
    }
    if (seen.has(keyId)) {
      throw new Error(`可信密钥标识重复：${keyId}`);
    }
    if (item.algorithm !== 'ed25519') {
      throw new Error(`可信密钥算法不受支持：${String(item.algorithm)}`);
    }
    const publicKey = readString(item.publicKey, 'publicKey');
    try {
      createPublicKey(publicKey);
    } catch {
      throw new Error(`可信公钥不合法：${keyId}`);
    }
    seen.add(keyId);
    result.push({ keyId, publicKey });
  });
  return result;
};

/**
 * 解析可信密钥文件路径
 * @returns 优先返回打包资源路径，其次开发目录
 */
export const resolveTrustedKeysFile = (): string => {
  const resourcesPath =
    typeof process.resourcesPath === 'string' ? process.resourcesPath : '';
  const candidates = [
    resourcesPath
      ? path.join(
          resourcesPath,
          'resources',
          'download-plugins',
          'trusted-keys.json',
        )
      : '',
    path.join(
      process.cwd(),
      'resources',
      'download-plugins',
      'trusted-keys.json',
    ),
  ].filter(Boolean);
  return candidates.find((candidate) => existsSync(candidate)) ?? candidates[0];
};

/**
 * 读取可信密钥
 * @returns 可信密钥列表
 */
export const loadTrustedPluginKeys = (): TrustedPluginKey[] => {
  const file = resolveTrustedKeysFile();
  if (!file || !existsSync(file)) {
    return [];
  }
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as unknown;
    return parseTrustedKeys(raw);
  } catch {
    return [];
  }
};
