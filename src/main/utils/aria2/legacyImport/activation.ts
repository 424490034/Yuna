import { lstat, readdir } from 'node:fs/promises';
import type { LegacyEngineCapabilities, LegacyReason } from './types';

/** 路径状态 */
export interface LegacyPathStat {
  /** 是否存在 */
  exists: boolean;
  /** 是否为文件 */
  isFile: boolean;
  /** 是否为目录 */
  isDirectory: boolean;
  /** 字节数 */
  size: number;
}

/** 激活文件系统接口 */
export interface LegacyActivationFs {
  /** 读取路径状态 */
  stat(filename: string): Promise<LegacyPathStat | null>;
  /** 读取目录条目 */
  list(directory: string): Promise<string[]>;
}

/** 激活结果 */
export type LegacyActivationOutcome = 'resume' | 'redownload' | 'unavailable';

/** 激活决策 */
export interface LegacyActivationDecision {
  /** 激活结果 */
  outcome: LegacyActivationOutcome;
  /** 展示原因 */
  reason: LegacyReason;
  /** 目标文件或目录是否存在 */
  payloadPresent: boolean;
  /** 控制文件是否存在 */
  controlPresent: boolean;
  /** 控制文件是否可继续使用 */
  controlUsable: boolean;
}

/**
 * 判断异常是否表示路径缺失
 * @param error 异常
 * @returns 是否为缺失
 */
const isMissing = (error: unknown): boolean =>
  (error as NodeJS.ErrnoException).code === 'ENOENT';

/** 默认激活文件系统 */
export const defaultLegacyActivationFs: LegacyActivationFs = {
  stat: async (filename) => {
    try {
      const stat = await lstat(filename);
      return {
        exists: true,
        isFile: stat.isFile(),
        isDirectory: stat.isDirectory(),
        size: stat.size,
      };
    } catch (error) {
      if (isMissing(error)) {
        return null;
      }
      throw error;
    }
  },
  list: async (directory) => {
    try {
      return await readdir(directory);
    } catch (error) {
      if (isMissing(error)) {
        return [];
      }
      throw error;
    }
  },
};

/**
 * 创建假定的可用引擎能力
 * @returns 引擎能力
 */
export const createAssumedCapabilities = (): LegacyEngineCapabilities => ({
  available: true,
  supportsHttp: true,
  supportsBt: true,
  supportsCheckpoint: true,
  version: null,
  reason: null,
});

/**
 * 创建不可用的引擎能力
 * @param reason 不可用原因
 * @returns 引擎能力
 */
export const createUnavailableCapabilities = (
  reason = 'legacyImport.errors.engineUnavailable',
): LegacyEngineCapabilities => ({
  available: false,
  supportsHttp: false,
  supportsBt: false,
  supportsCheckpoint: false,
  version: null,
  reason,
});

/**
 * 构造不可激活决策
 * @returns 激活决策
 */
const unavailableDecision = (): LegacyActivationDecision => ({
  outcome: 'unavailable',
  reason: 'activation-unavailable',
  payloadPresent: false,
  controlPresent: false,
  controlUsable: false,
});

/**
 * 判断 HTTP 目标是否存在可继续的检查点
 * @param input 决策参数
 * @returns 激活决策
 */
export const decideHttpActivation = async (input: {
  /** 输出路径 */
  outputPath: string;
  /** 引擎能力 */
  capabilities: LegacyEngineCapabilities;
  /** 文件系统 */
  fs?: LegacyActivationFs;
}): Promise<LegacyActivationDecision> => {
  if (!input.capabilities.available || !input.capabilities.supportsHttp) {
    return unavailableDecision();
  }
  const fs = input.fs ?? defaultLegacyActivationFs;
  const payload = await fs.stat(input.outputPath);
  const control = await fs.stat(`${input.outputPath}.aria2`);
  const payloadPresent = Boolean(payload?.isFile);
  const controlPresent = Boolean(control?.isFile);
  const controlUsable = Boolean(controlPresent && (control?.size ?? 0) > 0);
  if (payloadPresent && controlUsable && input.capabilities.supportsCheckpoint) {
    return {
      outcome: 'resume',
      reason: 'progress-retained',
      payloadPresent,
      controlPresent,
      controlUsable,
    };
  }
  return {
    outcome: 'redownload',
    reason:
      payloadPresent && controlPresent
        ? 'verification-required'
        : 'fresh-download-required',
    payloadPresent,
    controlPresent,
    controlUsable,
  };
};

/**
 * 判断 BT 控制文件是否存在
 * @param fs 文件系统
 * @param outputPath 输出路径
 * @param multiFile 是否多文件任务
 * @returns 是否存在控制文件
 */
const hasBtControlFile = async (
  fs: LegacyActivationFs,
  outputPath: string,
  multiFile: boolean,
): Promise<boolean> => {
  const single = await fs.stat(`${outputPath}.aria2`);
  if (single?.isFile) {
    return true;
  }
  if (!multiFile) {
    return false;
  }
  const entries = await fs.list(outputPath);
  return entries.some((name) => name.endsWith('.aria2'));
};

/**
 * 判断 BT 目标是否存在可继续的检查点
 * @param input 决策参数
 * @returns 激活决策
 */
export const decideBtActivation = async (input: {
  /** 输出路径 */
  outputPath: string;
  /** 是否多文件任务 */
  multiFile: boolean;
  /** 引擎能力 */
  capabilities: LegacyEngineCapabilities;
  /** 文件系统 */
  fs?: LegacyActivationFs;
}): Promise<LegacyActivationDecision> => {
  if (!input.capabilities.available || !input.capabilities.supportsBt) {
    return unavailableDecision();
  }
  const fs = input.fs ?? defaultLegacyActivationFs;
  const payload = await fs.stat(input.outputPath);
  const payloadPresent = input.multiFile
    ? Boolean(payload?.isDirectory)
    : Boolean(payload?.isFile);
  const controlPresent = await hasBtControlFile(
    fs,
    input.outputPath,
    input.multiFile,
  );
  if (payloadPresent && controlPresent && input.capabilities.supportsCheckpoint) {
    return {
      outcome: 'resume',
      reason: 'verification-required',
      payloadPresent,
      controlPresent,
      controlUsable: true,
    };
  }
  return {
    outcome: 'redownload',
    reason:
      payloadPresent && controlPresent
        ? 'verification-required'
        : 'fresh-download-required',
    payloadPresent,
    controlPresent,
    controlUsable: controlPresent,
  };
};
