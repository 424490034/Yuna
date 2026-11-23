// info FFmpeg/ffprobe 安装前后校验
// info 校验顺序：文件类型 → 大小 → 可选签名 → SHA-256 摘要
// info 未提供摘要或签名时结论为 unverified，绝不声称已校验

import { promises as fs } from 'node:fs';
import { isExecutableMagic, readFfmpegMagic } from './ffmpegExecutable';
import {
  hashFfmpegFile,
  verifyFfmpegFileSignature,
} from './ffmpegSignature';
import { inspectFfmpegTrust } from './ffmpegTrust';
import {
  readFfmpegVerificationExpectation,
  type FfmpegBinaryName,
} from './ffmpegVerificationConfig';
import type {
  FfmpegBinariesVerification,
  FfmpegVerificationIssue,
  FfmpegVerificationResult,
  FfmpegVerificationStatus,
  VerifyFfmpegBinariesParams,
  VerifyFfmpegBinaryParams,
} from './ffmpegVerificationTypes';

export type {
  FfmpegBinariesVerification,
  FfmpegTrustStatus,
  FfmpegVerificationIssue,
  FfmpegVerificationResult,
  FfmpegVerificationStatus,
  VerifyFfmpegBinariesParams,
  VerifyFfmpegBinaryParams,
} from './ffmpegVerificationTypes';
export { buildFfmpegSignaturePayload } from './ffmpegSignature';

/** 未配置任何摘要时允许的最小文件体积（1 MiB） */
const DEFAULT_MIN_BYTES = 1024 * 1024;

/** 汇总用户提示 */
const buildMessage = (
  name: FfmpegBinaryName,
  status: FfmpegVerificationStatus,
  issues: FfmpegVerificationIssue[],
  signatureChecked: boolean,
): string => {
  const label = name === 'ffmpeg' ? 'FFmpeg' : 'FFprobe';
  if (status === 'failed') {
    const reasons = issues
      .filter((issue) => issue.fatal)
      .map((issue) => issue.message)
      .join('；');
    return `${label} 校验失败：${reasons}`;
  }
  if (status === 'verified') {
    return `${label} 校验通过（SHA-256${signatureChecked ? ' 与签名' : ''}）`;
  }
  return `${label} 未提供发布摘要或签名，未执行完整性校验`;
};

/**
 * 校验单个 FFmpeg/ffprobe 二进制
 * @param params 校验参数
 * @returns 校验结果
 */
export const verifyFfmpegBinary = async (
  params: VerifyFfmpegBinaryParams,
): Promise<FfmpegVerificationResult> => {
  const platform = params.platform ?? process.platform;
  const env = params.env ?? process.env;
  const issues: FfmpegVerificationIssue[] = [];
  const trust = inspectFfmpegTrust(params.path, platform);
  let sizeBytes: number | null = null;
  let sha256: string | null = null;
  let executable = false;
  let digestConfigured = false;
  let signatureChecked = false;
  try {
    const stat = await fs.stat(params.path);
    if (!stat.isFile()) {
      issues.push({ code: 'not-file', message: '目标不是普通文件', fatal: true });
    }
    sizeBytes = stat.size;
    const magic = await readFfmpegMagic(params.path);
    executable = isExecutableMagic(magic, platform);
    if (!executable) {
      issues.push({
        code: 'invalid-executable',
        message: '文件类型不是当前平台的可执行文件',
        fatal: true,
      });
    }
    if (platform !== 'win32' && (stat.mode & 0o111) === 0) {
      executable = false;
      issues.push({
        code: 'not-executable',
        message: '文件缺少可执行权限',
        fatal: true,
      });
    }
    const expectation = readFfmpegVerificationExpectation({
      name: params.name,
      binaryPath: params.path,
      env,
    });
    digestConfigured = Boolean(expectation.sha256);
    const minBytes = expectation.minBytes ?? DEFAULT_MIN_BYTES;
    if (expectation.sizeBytes !== undefined) {
      if (stat.size !== expectation.sizeBytes) {
        issues.push({
          code: 'size-mismatch',
          message: `文件大小 ${stat.size} 与期望 ${expectation.sizeBytes} 不一致`,
          fatal: true,
        });
      }
    } else if (stat.size < minBytes) {
      issues.push({
        code: 'size-mismatch',
        message: `文件大小 ${stat.size} 小于最小要求 ${minBytes}`,
        fatal: true,
      });
    }
    if (
      expectation.maxBytes !== undefined &&
      stat.size > expectation.maxBytes
    ) {
      issues.push({
        code: 'size-mismatch',
        message: `文件大小 ${stat.size} 超过上限 ${expectation.maxBytes}`,
        fatal: true,
      });
    }
    if (expectation.sha256 || expectation.signature) {
      sha256 = await hashFfmpegFile(params.path);
    }
    if (expectation.sha256 && sha256 !== expectation.sha256) {
      issues.push({
        code: 'sha256-mismatch',
        message: 'SHA-256 与发布摘要不一致',
        fatal: true,
      });
    }
    if (expectation.signature) {
      if (!expectation.publicKeyPem) {
        issues.push({
          code: 'signature-key-missing',
          message: '已配置签名但缺少公钥',
          fatal: true,
        });
      } else if (sha256 && sizeBytes !== null) {
        signatureChecked = verifyFfmpegFileSignature({
          name: params.name,
          sha256,
          sizeBytes,
          signature: expectation.signature,
          publicKeyPem: expectation.publicKeyPem,
        });
        if (!signatureChecked) {
          issues.push({
            code: 'signature-invalid',
            message: '发布签名验证失败',
            fatal: true,
          });
        }
      }
    }
    if (!expectation.sha256 && !expectation.signature) {
      issues.push({
        code: 'missing-digest',
        message: '未配置 SHA-256 或签名',
        fatal: false,
      });
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    issues.push({
      code: 'read-failed',
      message: `读取二进制失败：${detail}`,
      fatal: true,
    });
  }
  const failed = issues.some((issue) => issue.fatal);
  const integrityVerified = !failed && (digestConfigured || signatureChecked);
  const status: FfmpegVerificationStatus = failed
    ? 'failed'
    : integrityVerified
      ? 'verified'
      : 'unverified';
  return {
    name: params.name,
    status,
    path: params.path,
    sizeBytes,
    sha256,
    digestConfigured,
    signatureChecked,
    executable,
    issues,
    trust,
    message: buildMessage(params.name, status, issues, signatureChecked),
  };
};

/**
 * 校验运行时中的 ffmpeg/ffprobe
 * @param params 校验参数
 * @returns 聚合校验结果
 */
export const verifyFfmpegBinaries = async (
  params: VerifyFfmpegBinariesParams,
): Promise<FfmpegBinariesVerification> => {
  const platform = params.platform ?? process.platform;
  const env = params.env ?? process.env;
  const ffmpeg = params.runtime.ffmpegPath
    ? await verifyFfmpegBinary({
        name: 'ffmpeg',
        path: params.runtime.ffmpegPath,
        platform,
        env,
      })
    : null;
  const ffprobe = params.runtime.ffprobePath
    ? await verifyFfmpegBinary({
        name: 'ffprobe',
        path: params.runtime.ffprobePath,
        platform,
        env,
      })
    : null;
  const results = [ffmpeg, ffprobe].filter(
    (item): item is FfmpegVerificationResult => item !== null,
  );
  const failed = results.some((item) => item.status === 'failed');
  const verified =
    results.length > 0 && results.every((item) => item.status === 'verified');
  const status: FfmpegVerificationStatus = failed
    ? 'failed'
    : verified
      ? 'verified'
      : 'unverified';
  return {
    status,
    message: results.map((item) => item.message).join('；'),
    ffmpeg,
    ffprobe,
  };
};
