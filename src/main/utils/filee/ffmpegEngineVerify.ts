// info 转换内核 FFmpeg 安装完成后的校验与回滚
// info 校验失败时移除刚安装的引擎，避免继续使用未通过校验的二进制

import { resolveFfmpegRuntime, type FfmpegRuntime } from '../node/ffmpegResolver';
import {
  verifyFfmpegBinaries,
  type FfmpegBinariesVerification,
} from '../node/ffmpegVerification';
import { setFfmpegInstallError } from './ffmpegInstallError';
import type { FileeEngineInstallProgress } from './types';

/** 安装后校验依赖 */
export interface FfmpegEngineVerifyDeps {
  /** 移除引擎（回滚） */
  removeEngine: (engineId: string) => Promise<void>;
  /** 解析运行时 */
  resolveRuntime?: () => FfmpegRuntime;
  /** 校验实现 */
  verify?: typeof verifyFfmpegBinaries;
}

/** 安装后校验结果 */
export interface FfmpegEngineVerifyOutcome {
  /** 校验结果 */
  verification: FfmpegBinariesVerification;
  /** 是否已回滚 */
  rolledBack: boolean;
  /** 回滚失败原因 */
  rollbackError?: string;
}

/** 安装校验状态回调 */
export interface FfmpegInstallVerificationHooks {
  /** 写入进度 */
  setProgress: (progress: FileeEngineInstallProgress) => void;
  /** 清除进度 */
  clearProgress: () => void;
  /** 写入错误 */
  setError: (message: string) => void;
  /** 记录普通日志 */
  logInfo: (message: string) => void;
  /** 记录告警日志 */
  logWarn: (message: string) => void;
}

/** 安装校验执行依赖 */
export interface RunFfmpegInstallVerificationDeps
  extends FfmpegEngineVerifyDeps {
  /** 状态回调 */
  hooks: FfmpegInstallVerificationHooks;
}

/**
 * 校验转换内核安装后的 FFmpeg，失败时回滚
 * @param deps 依赖
 * @returns 校验与回滚结果
 */
export const verifyFfmpegEngineInstall = async (
  deps: FfmpegEngineVerifyDeps,
): Promise<FfmpegEngineVerifyOutcome> => {
  const resolveRuntime = deps.resolveRuntime ?? resolveFfmpegRuntime;
  const verify = deps.verify ?? verifyFfmpegBinaries;
  // info 安装后执行功能探测，确认共享构建的二进制与动态库可实际运行
  const verification = await verify({
    runtime: resolveRuntime(),
    functionalProbe: true,
  });
  if (verification.status !== 'failed') {
    return { verification, rolledBack: false };
  }
  try {
    await deps.removeEngine('ffmpeg');
    return { verification, rolledBack: true };
  } catch (error) {
    return {
      verification,
      rolledBack: false,
      rollbackError: error instanceof Error ? error.message : String(error),
    };
  }
};

/**
 * 执行安装后校验并同步进度/错误状态
 * @param deps 依赖
 */
export const runFfmpegInstallVerification = async (
  deps: RunFfmpegInstallVerificationDeps,
): Promise<void> => {
  const { hooks } = deps;
  hooks.setProgress({
    engineId: 'ffmpeg',
    stage: 'verifying',
    fraction: 1,
    bytesDone: 0,
    bytesTotal: 0,
  });
  try {
    const { verification, rolledBack, rollbackError } =
      await verifyFfmpegEngineInstall(deps);
    if (verification.status === 'failed') {
      const suffix = rolledBack
        ? '，已回滚安装'
        : rollbackError
          ? `，回滚失败：${rollbackError}`
          : '';
      const message = `${verification.message}${suffix}`;
      hooks.setError(message);
      setFfmpegInstallError(message);
      return;
    }
    if (verification.status === 'unverified') {
      hooks.logWarn(
        `[filee] ffmpeg install unverified: ${verification.message}`,
      );
      return;
    }
    hooks.logInfo(`[filee] ffmpeg install verified: ${verification.message}`);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    const message = `FFmpeg 安装后校验失败：${detail}`;
    hooks.setError(message);
    setFfmpegInstallError(message);
  } finally {
    hooks.clearProgress();
  }
};
