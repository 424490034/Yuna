import {
  verifyFfmpegBinary,
  type FfmpegVerificationResult,
} from '../../../main/utils/node/ffmpegVerification';

/** Headless 校验选项 */
export interface HeadlessFfmpegVerificationOptions {
  /** 环境变量 */
  env?: NodeJS.ProcessEnv;
  /** 平台 */
  platform?: NodeJS.Platform;
}

/**
 * 描述 Headless FFmpeg 校验状态
 * 未配置摘要时返回 unverified；配置摘要后按 SHA-256/签名校验
 * @param binaryPath 二进制路径
 * @param options 校验选项
 * @returns 校验结果（无路径时为 null）
 */
export const describeHeadlessFfmpegVerification = async (
  binaryPath: string | null,
  options: HeadlessFfmpegVerificationOptions = {},
): Promise<FfmpegVerificationResult | null> => {
  if (!binaryPath) {
    return null;
  }
  return verifyFfmpegBinary({
    name: 'ffmpeg',
    path: binaryPath,
    env: options.env ?? process.env,
    platform: options.platform ?? process.platform,
  });
};
