// info FFmpeg/ffprobe 校验期望读取
// info 支持环境变量与发布元数据（JSON）两种来源，环境变量优先
// info 未提供摘要或签名时返回空期望，由校验层报告“未校验”而不是伪造通过

import fs from 'node:fs';
import path from 'node:path';

/** 需要校验的二进制逻辑名 */
export type FfmpegBinaryName = 'ffmpeg' | 'ffprobe';

/** 单个二进制的校验期望 */
export interface FfmpegVerificationExpectation {
  /** 期望 SHA-256（小写十六进制） */
  sha256?: string;
  /** Base64 签名 */
  signature?: string;
  /** PEM 公钥内容 */
  publicKeyPem?: string;
  /** 期望文件字节数 */
  sizeBytes?: number;
  /** 允许的最小字节数 */
  minBytes?: number;
  /** 允许的最大字节数 */
  maxBytes?: number;
  /** 期望来源 */
  source: 'env' | 'release-metadata' | 'none';
}

/** 校验期望读取参数 */
export interface ReadFfmpegVerificationExpectationParams {
  /** 二进制逻辑名 */
  name: FfmpegBinaryName;
  /** 二进制绝对路径 */
  binaryPath: string;
  /** 环境变量 */
  env: NodeJS.ProcessEnv;
}

/** 发布元数据中的单个二进制条目 */
interface ReleaseBinaryEntry {
  /** 摘要 */
  sha256?: string;
  /** 签名 */
  signature?: string;
  /** 公钥 */
  publicKeyPem?: string;
  /** 文件大小 */
  sizeBytes?: number;
  /** 最小大小 */
  minBytes?: number;
  /** 最大大小 */
  maxBytes?: number;
}

/** 判断是否为普通对象 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/** 读取字符串字段 */
const readString = (
  record: Record<string, unknown>,
  key: string,
): string | undefined => {
  const value = record[key];
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
};

/** 读取环境变量字符串 */
const readEnvString = (
  env: NodeJS.ProcessEnv,
  key: string,
): string | undefined => {
  const value = (env[key] ?? '').trim();
  return value ? value : undefined;
};

/** 读取正数字段 */
const readNumber = (
  record: Record<string, unknown>,
  key: string,
): number | undefined => {
  const value = record[key];
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : undefined;
};

/** 读取环境变量中的正数 */
const readEnvNumber = (
  env: NodeJS.ProcessEnv,
  key: string,
): number | undefined => {
  const value = (env[key] ?? '').trim();
  if (!value) {
    return undefined;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
};

/** 规范化 SHA-256 文本 */
export const normalizeSha256 = (value: string): string =>
  value.trim().toLowerCase().replace(/^sha256:/, '');

/** 读取环境变量期望 */
const readEnvExpectation = (
  name: FfmpegBinaryName,
  env: NodeJS.ProcessEnv,
): FfmpegVerificationExpectation => {
  const prefix = name === 'ffmpeg' ? 'YUNA_FFMPEG' : 'YUNA_FFPROBE';
  const sha256 = readEnvString(env, `${prefix}_SHA256`);
  const signature = readEnvString(env, `${prefix}_SIGNATURE`);
  const publicKeyPem = readEnvString(env, `${prefix}_PUBLIC_KEY`);
  const sizeBytes = readEnvNumber(env, `${prefix}_SIZE_BYTES`);
  const minBytes = readEnvNumber(env, `${prefix}_MIN_BYTES`);
  const maxBytes = readEnvNumber(env, `${prefix}_MAX_BYTES`);
  const configured =
    sha256 || signature || publicKeyPem || sizeBytes || minBytes || maxBytes;
  return {
    ...(sha256 ? { sha256: normalizeSha256(sha256) } : {}),
    ...(signature ? { signature } : {}),
    ...(publicKeyPem ? { publicKeyPem } : {}),
    ...(sizeBytes ? { sizeBytes } : {}),
    ...(minBytes ? { minBytes } : {}),
    ...(maxBytes ? { maxBytes } : {}),
    source: configured ? 'env' : 'none',
  };
};

/** 解析公钥内容（支持 PEM 文本或公钥文件路径） */
const resolvePublicKeyMaterial = (
  value: string | undefined,
): string | undefined => {
  if (!value) {
    return undefined;
  }
  if (value.includes('BEGIN')) {
    return value;
  }
  try {
    return fs.readFileSync(value, 'utf8');
  } catch {
    throw new Error(`FFmpeg 公钥读取失败：${value}`);
  }
};

/** 从发布元数据中提取单个二进制条目 */
const pickReleaseEntry = (
  metadata: Record<string, unknown>,
  name: FfmpegBinaryName,
): ReleaseBinaryEntry => {
  const binaries = isRecord(metadata.binaries) ? metadata.binaries : {};
  const entry: Record<string, unknown> = isRecord(binaries[name])
    ? binaries[name]
    : {};
  return {
    sha256: readString(entry, 'sha256'),
    signature: readString(entry, 'signature'),
    publicKeyPem: readString(entry, 'publicKeyPem'),
    sizeBytes: readNumber(entry, 'sizeBytes'),
    minBytes: readNumber(entry, 'minBytes'),
    maxBytes: readNumber(entry, 'maxBytes'),
  };
};

/** 读取发布元数据（显式路径缺失或解析失败时给出明确错误） */
const readReleaseEntry = (
  name: FfmpegBinaryName,
  env: NodeJS.ProcessEnv,
  binaryPath: string,
): ReleaseBinaryEntry | null => {
  const explicitPath = (env.YUNA_FFMPEG_RELEASE_METADATA ?? '').trim();
  const metadataPath = explicitPath
    ? explicitPath
    : path.join(path.dirname(binaryPath), 'ffmpeg-release.json');
  if (!fs.existsSync(metadataPath)) {
    if (explicitPath) {
      throw new Error(`FFmpeg 发布元数据不存在：${metadataPath}`);
    }
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(
      fs.readFileSync(metadataPath, 'utf8'),
    );
    if (!isRecord(parsed)) {
      throw new Error('发布元数据不是对象');
    }
    return pickReleaseEntry(parsed, name);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`FFmpeg 发布元数据解析失败：${detail}`);
  }
};

/** 合并元数据与环境变量期望（环境变量优先） */
export const readFfmpegVerificationExpectation = (
  params: ReadFfmpegVerificationExpectationParams,
): FfmpegVerificationExpectation => {
  const { name, binaryPath, env } = params;
  const fromEnv = readEnvExpectation(name, env);
  const metadata = readReleaseEntry(name, env, binaryPath);
  const sha256 = fromEnv.sha256 ?? metadata?.sha256;
  const signature = fromEnv.signature ?? metadata?.signature;
  const publicKeyPem = resolvePublicKeyMaterial(
    fromEnv.publicKeyPem ?? metadata?.publicKeyPem,
  );
  const sizeBytes = fromEnv.sizeBytes ?? metadata?.sizeBytes;
  const minBytes = fromEnv.minBytes ?? metadata?.minBytes;
  const maxBytes = fromEnv.maxBytes ?? metadata?.maxBytes;
  return {
    ...(sha256 ? { sha256 } : {}),
    ...(signature ? { signature } : {}),
    ...(publicKeyPem ? { publicKeyPem } : {}),
    ...(sizeBytes ? { sizeBytes } : {}),
    ...(minBytes ? { minBytes } : {}),
    ...(maxBytes ? { maxBytes } : {}),
    source:
      fromEnv.source === 'env'
        ? 'env'
        : metadata
          ? 'release-metadata'
          : 'none',
  };
};
