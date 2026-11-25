// info FFmpeg 校验结果类型

import type { FfmpegRuntime } from './ffmpegResolver';
import type { FfmpegFunctionalProbe } from './ffmpegFunctionalProbe';
import type { FfmpegBinaryName } from './ffmpegVerificationConfig';

/** 校验结论 */
export type FfmpegVerificationStatus = 'verified' | 'unverified' | 'failed';

/** 校验问题 */
export interface FfmpegVerificationIssue {
  /** 问题码 */
  code: string;
  /** 问题说明 */
  message: string;
  /** 是否导致校验失败 */
  fatal: boolean;
}

/** macOS 信任状态 */
export interface FfmpegTrustStatus {
  /** 是否适用于当前平台 */
  supported: boolean;
  /** 隔离属性状态 */
  quarantine: 'none' | 'quarantined' | 'unknown';
  /** 代码签名状态 */
  codeSignature: 'valid' | 'invalid' | 'unsigned' | 'unknown';
  /** Gatekeeper 评估状态 */
  gatekeeper: 'accepted' | 'rejected' | 'unknown';
  /** 是否需要用户手动确认 */
  requiresUserAction: boolean;
  /** 面向用户的提示 */
  message: string | null;
}

/** 单个二进制校验结果 */
export interface FfmpegVerificationResult {
  /** 逻辑名 */
  name: FfmpegBinaryName;
  /** 校验结论 */
  status: FfmpegVerificationStatus;
  /** 二进制路径 */
  path: string;
  /** 文件大小 */
  sizeBytes: number | null;
  /** 计算得到的 SHA-256（未配置摘要/签名时不计算） */
  sha256: string | null;
  /** 是否配置了摘要 */
  digestConfigured: boolean;
  /** 是否执行并验证了签名 */
  signatureChecked: boolean;
  /** 功能探测是否已执行并通过 */
  functionalProbeChecked: boolean;
  /** 是否通过可执行文件类型校验 */
  executable: boolean;
  /** 校验问题列表 */
  issues: FfmpegVerificationIssue[];
  /** macOS 信任状态 */
  trust: FfmpegTrustStatus;
  /** 面向用户的提示 */
  message: string;
}

/** 多二进制校验结果 */
export interface FfmpegBinariesVerification {
  /** 聚合结论 */
  status: FfmpegVerificationStatus;
  /** 聚合提示 */
  message: string;
  /** ffmpeg 校验结果 */
  ffmpeg: FfmpegVerificationResult | null;
  /** ffprobe 校验结果 */
  ffprobe: FfmpegVerificationResult | null;
}

/** 单二进制校验参数 */
export interface VerifyFfmpegBinaryParams {
  /** 逻辑名 */
  name: FfmpegBinaryName;
  /** 二进制路径 */
  path: string;
  /** 平台 */
  platform?: NodeJS.Platform;
  /** 环境变量 */
  env?: NodeJS.ProcessEnv;
  /** 功能探测：true 使用默认探测，函数用于测试注入；缺省不执行 */
  functionalProbe?: boolean | FfmpegFunctionalProbe;
}

/** 多二进制校验参数 */
export interface VerifyFfmpegBinariesParams {
  /** 运行时 */
  runtime: FfmpegRuntime;
  /** 平台 */
  platform?: NodeJS.Platform;
  /** 环境变量 */
  env?: NodeJS.ProcessEnv;
  /** 功能探测：true 使用默认探测，函数用于测试注入；缺省不执行 */
  functionalProbe?: boolean | FfmpegFunctionalProbe;
}
