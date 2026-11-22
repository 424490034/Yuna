import { createPublicKey, verify } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  evaluateTrustedKey,
  parseTrustedKeys,
  type TrustedPluginKey,
} from '../../../src/main/utils/downloadPlugins/external/trustKeys';

/** 市场索引最大字节数 */
const MAX_INDEX_BYTES = 4 * 1024 * 1024;

/** 签名文件最大字节数 */
const MAX_SIGNATURE_BYTES = 16 * 1024;

/** 可信密钥文件最大字节数 */
const MAX_TRUST_KEYS_BYTES = 64 * 1024;

/** 密钥标识格式 */
const KEY_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{2,63}$/;

/** 市场索引签名文件 */
export interface MarketplaceSignatureFile {
  /** 文件版本 */
  version: 1;
  /** 签名算法 */
  algorithm: 'ed25519';
  /** 签名密钥标识 */
  keyId: string;
  /** Base64 签名 */
  signature: string;
}

/** 市场索引校验状态 */
export type MarketplaceSignatureStatus =
  | 'verified'
  | 'invalid'
  | 'untrusted'
  | 'revoked'
  | 'expired';

/** 市场索引校验结果 */
export interface MarketplaceVerification {
  /** 校验状态 */
  status: MarketplaceSignatureStatus;
  /** 签名密钥标识 */
  keyId?: string;
  /** 失败原因 */
  error?: string;
  /** 索引原文 */
  raw: string;
  /** 签名原文 */
  signatureRaw: string;
  /** 索引对象 */
  index: Record<string, unknown>;
}

/** 校验参数 */
export interface VerifyMarketplaceOptions {
  /** 索引文件 */
  indexFile: string;
  /** 签名文件 */
  signatureFile: string;
  /** 可信密钥文件 */
  trustedKeysFile: string;
  /** 当前时间 */
  now?: number;
}

/** 导入参数 */
export interface ImportMarketplaceOptions extends VerifyMarketplaceOptions {
  /** 插件数据根目录 */
  dataDir: string;
  /** 市场源地址 */
  url: string;
  /** 渠道 */
  channel: 'stable' | 'beta';
}

/** 导入结果 */
export interface MarketplaceImportResult {
  /** 源配置路径 */
  sourcePath: string;
  /** 缓存路径 */
  cachePath: string;
  /** 索引签名密钥 */
  keyId: string;
  /** 插件条目数 */
  plugins: number;
}

/**
 * 判断是否为普通对象
 * @param value 原始值
 * @returns 是否对象
 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * 解析签名文件
 * @param value 原始值
 * @returns 签名文件
 */
const parseSignature = (value: unknown): MarketplaceSignatureFile => {
  if (!isRecord(value)) {
    throw new Error('签名文件必须为对象');
  }
  if (value.version !== 1 || value.algorithm !== 'ed25519') {
    throw new Error('签名文件版本或算法不受支持');
  }
  if (typeof value.keyId !== 'string' || !KEY_ID_PATTERN.test(value.keyId)) {
    throw new Error('签名文件 keyId 不合法');
  }
  if (typeof value.signature !== 'string') {
    throw new Error('签名文件 signature 必须为字符串');
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value.signature)) {
    throw new Error('签名不是合法 Base64');
  }
  if (Buffer.from(value.signature, 'base64').length !== 64) {
    throw new Error('签名长度不合法');
  }
  return {
    version: 1,
    algorithm: 'ed25519',
    keyId: value.keyId,
    signature: value.signature,
  };
};

/**
 * 读取限定大小的文本文件
 * @param file 文件路径
 * @param maxBytes 最大字节数
 * @param label 名称
 * @returns 文本
 */
const readBounded = async (
  file: string,
  maxBytes: number,
  label: string,
): Promise<string> => {
  const raw = await readFile(file);
  if (raw.byteLength > maxBytes) {
    throw new Error(`${label}超过大小限制`);
  }
  return raw.toString('utf8');
};

/**
 * 校验市场索引签名与密钥生命周期
 * @param options 校验参数
 * @returns 校验结果
 */
export const verifyMarketplaceIndexFile = async (
  options: VerifyMarketplaceOptions,
): Promise<MarketplaceVerification> => {
  const raw = await readBounded(
    options.indexFile,
    MAX_INDEX_BYTES,
    '市场索引',
  );
  const signatureRaw = await readBounded(
    options.signatureFile,
    MAX_SIGNATURE_BYTES,
    '市场索引签名',
  );
  const index: unknown = JSON.parse(raw);
  if (!isRecord(index)) {
    throw new Error('市场索引必须为对象');
  }
  const signature = parseSignature(JSON.parse(signatureRaw) as unknown);
  const trustedKeys: TrustedPluginKey[] = parseTrustedKeys(
    JSON.parse(
      await readBounded(
        options.trustedKeysFile,
        MAX_TRUST_KEYS_BYTES,
        '可信密钥',
      ),
    ) as unknown,
  );
  const trusted = trustedKeys.find((key) => key.keyId === signature.keyId);
  if (!trusted) {
    return {
      status: 'untrusted',
      keyId: signature.keyId,
      raw,
      signatureRaw,
      index,
    };
  }
  const state = evaluateTrustedKey(trusted, options.now);
  if (state === 'revoked') {
    return {
      status: 'revoked',
      keyId: signature.keyId,
      error: '签名密钥已撤销',
      raw,
      signatureRaw,
      index,
    };
  }
  if (state !== 'active') {
    return {
      status: 'expired',
      keyId: signature.keyId,
      error: state === 'not-yet-valid' ? '签名密钥尚未生效' : '签名密钥已过期',
      raw,
      signatureRaw,
      index,
    };
  }
  const valid = verify(
    null,
    Buffer.from(raw, 'utf8'),
    createPublicKey(trusted.publicKey),
    Buffer.from(signature.signature, 'base64'),
  );
  return {
    status: valid ? 'verified' : 'invalid',
    keyId: signature.keyId,
    raw,
    signatureRaw,
    index,
  };
};

/**
 * 导入已验签市场索引到本地缓存
 * @param options 导入参数
 * @returns 写入路径
 */
export const importMarketplaceIndex = async (
  options: ImportMarketplaceOptions,
): Promise<MarketplaceImportResult> => {
  const url = options.url.trim();
  if (!url.startsWith('https://')) {
    throw new Error('市场源地址必须使用 HTTPS');
  }
  const result = await verifyMarketplaceIndexFile(options);
  if (result.status !== 'verified') {
    throw new Error(`市场索引校验失败：${result.status}`);
  }
  const now = options.now ?? Date.now();
  const plugins = Array.isArray(result.index.plugins)
    ? result.index.plugins.length
    : 0;
  const sourcePath = path.join(options.dataDir, 'marketplace-source.json');
  const cachePath = path.join(options.dataDir, 'marketplace-cache.json');
  await mkdir(options.dataDir, { recursive: true });
  await writeFile(
    sourcePath,
    `${JSON.stringify({ url, channel: options.channel }, null, 2)}\n`,
    'utf8',
  );
  await writeFile(
    cachePath,
    `${JSON.stringify(
      {
        cacheFormat: 2,
        url,
        channel: options.channel,
        etag: null,
        fetchedAt: now,
        raw: result.raw,
        signature: result.signatureRaw,
        signerKeyId: result.keyId ?? null,
        index: result.index,
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
  return { sourcePath, cachePath, keyId: result.keyId ?? '', plugins };
};
