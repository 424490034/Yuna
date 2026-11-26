// info FFmpeg/ffprobe 安装前后校验
// info 校验顺序：文件类型 → 大小 → 可选签名 → SHA-256 摘要
// info 未提供摘要或签名时结论为 unverified，绝不声称已校验

import { promises as fs } from 'node:fs';
import path from 'node:path';
import { isExecutableMagic, readFfmpegMagic } from './ffmpegExecutable';
import { probeFfmpegBinary } from './ffmpegFunctionalProbe';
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

/** 未识别为共享构建时的默认健全性阈值（1 MiB） */
const DEFAULT_MIN_BYTES = 1024 * 1024;

/** 共享构建加载器可执行文件的默认阈值（64 KiB） */
const SHARED_MIN_BYTES = 64 * 1024;

/** 共享构建运行时动态库命名（Windows DLL / Linux lib*.so / macOS lib*.dylib） */
const SHARED_RUNTIME_PATTERN =
  /^(?:lib)?(?:avcodec|avformat|avutil|avfilter|swscale|swresample|postproc)[^/\\]*\.(?:dll|so(?:\.\d+)*|dylib)$/i;

/** 判断同目录是否存在共享运行时动态库 */
const hasSharedFfmpegRuntime = async (binaryPath: string): Promise<boolean> => {
  try {
    const entries = await fs.readdir(path.dirname(binaryPath));
    return entries.some((name) => SHARED_RUNTIME_PATTERN.test(name));
  } catch {
    return false;
  }
};

/** 汇总用户提示参数 */
interface BuildMessageParams {
  /** 逻辑名 */
  name: FfmpegBinaryName;
  /** 校验结论 */
  status: FfmpegVerificationStatus;
  /** 校验问题列表 */
  issues: FfmpegVerificationIssue[];
  /** 是否执行并验证了签名 */
  signatureChecked: boolean;
  /** 功能探测是否已执行并通过 */
  functionalProbeChecked: boolean;
}

/** 汇总用户提示 */
const buildMessage = (params: BuildMessageParams): string => {
  const { name, status, issues, signatureChecked, functionalProbeChecked } =
    params;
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
  return functionalProbeChecked
    ? `${label} 功能探测通过，但未提供发布摘要或签名，未执行完整性校验`
    : `${label} 未提供发布摘要或签名，未执行完整性校验`;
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
  let functionalProbeChecked = false;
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
    // info 共享构建的可执行文件只是加载器，体积天然较小；按同目录动态库识别布局
    const sharedRuntime = await hasSharedFfmpegRuntime(params.path);
    // info 共享布局使用较低阈值，避免把合法加载器误判为损坏
    const defaultMinBytes = sharedRuntime ? SHARED_MIN_BYTES : DEFAULT_MIN_BYTES;
    // info 显式阈值优先于默认阈值
    const minBytes = expectation.minBytes ?? defaultMinBytes;
    // info 仅显式阈值保持致命，默认阈值只作提示
    const minBytesExplicit = expectation.minBytes !== undefined;
    if (expectation.sizeBytes !== undefined) {
      if (stat.size !== expectation.sizeBytes) {
        issues.push({
          code: 'size-mismatch',
          message: `文件大小 ${stat.size} 与期望 ${expectation.sizeBytes} 不一致`,
          fatal: true,
        });
      }
    } else if (stat.size < minBytes) {
      // info 默认阈值仅作健全性提示；显式阈值仍保持致命
      issues.push({
        code: 'size-mismatch',
        message: `文件大小 ${stat.size} 小于最小要求 ${minBytes}`,
        fatal: minBytesExplicit,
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
  // info 功能探测作为决定性命中：可执行且无硬性失败时执行版本命令
  const probeOption = params.functionalProbe;
  if (
    probeOption &&
    executable &&
    !issues.some((issue) => issue.fatal) &&
    !(platform === 'darwin' && trust.requiresUserAction)
  ) {
    try {
      // info true 使用默认探测，函数用于测试注入
      const probe = probeOption === true ? probeFfmpegBinary : probeOption;
      // info 执行 -version 并校验版本 banner
      const probeResult = await probe(params.path, params.name);
      if (probeResult.ok) {
        functionalProbeChecked = true;
      } else {
        issues.push({
          code: 'functional-probe-failed',
          message: `功能探测失败：${probeResult.error ?? '版本命令未通过'}`,
          fatal: true,
        });
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      issues.push({
        code: 'functional-probe-failed',
        message: `功能探测失败：${detail}`,
        fatal: true,
      });
    }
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
    functionalProbeChecked,
    executable,
    issues,
    trust,
    message: buildMessage({
      name: params.name,
      status,
      issues,
      signatureChecked,
      functionalProbeChecked,
    }),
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
        functionalProbe: params.functionalProbe,
      })
    : null;
  const ffprobe = params.runtime.ffprobePath
    ? await verifyFfmpegBinary({
        name: 'ffprobe',
        path: params.runtime.ffprobePath,
        platform,
        env,
        functionalProbe: params.functionalProbe,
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
