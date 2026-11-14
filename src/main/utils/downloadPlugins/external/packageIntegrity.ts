import { statSync } from 'node:fs';
import fsp from 'node:fs/promises';
import {
  computePackageDigest,
  computePackageDigestSync,
} from './packageDigest';
import { PLUGIN_SIGNATURE_FILE } from './signature';

/** 包完整性状态 */
export type PackageIntegrityStatus = 'ok' | 'mismatch' | 'missing' | 'error';

/** 包完整性校验结果 */
export interface PackageIntegrityResult {
  /** 校验状态 */
  status: PackageIntegrityStatus;
  /** 实际摘要 */
  actualDigest?: string;
  /** 期望摘要 */
  expectedDigest: string;
  /** 异常信息 */
  error?: string;
}

/** 判断错误是否为路径不存在 */
const isNotFoundError = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  (error as { code?: unknown }).code === 'ENOENT';

/** 解析错误信息 */
const resolveErrorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** 比较摘要并生成结果 */
const buildResult = (
  actualDigest: string,
  expectedDigest: string,
): PackageIntegrityResult => ({
  status:
    actualDigest.toLowerCase() === expectedDigest.toLowerCase()
      ? 'ok'
      : 'mismatch',
  actualDigest,
  expectedDigest,
});

/**
 * 校验已安装插件包完整性
 * @param packageDir 安装目录
 * @param expectedDigest 安装记录摘要
 * @returns 校验结果
 */
export const verifyPackageIntegrity = async (
  packageDir: string,
  expectedDigest: string,
): Promise<PackageIntegrityResult> => {
  try {
    const stat = await fsp.stat(packageDir);
    if (!stat.isDirectory()) {
      return { status: 'missing', expectedDigest };
    }
  } catch (error) {
    if (isNotFoundError(error)) {
      return { status: 'missing', expectedDigest };
    }
    return {
      status: 'error',
      expectedDigest,
      error: resolveErrorMessage(error),
    };
  }
  try {
    const actualDigest = await computePackageDigest(packageDir, {
      exclude: [PLUGIN_SIGNATURE_FILE],
    });
    return buildResult(actualDigest, expectedDigest);
  } catch (error) {
    return {
      status: 'error',
      expectedDigest,
      error: resolveErrorMessage(error),
    };
  }
};

/**
 * 同步校验已安装插件包完整性
 * @param packageDir 安装目录
 * @param expectedDigest 安装记录摘要
 * @returns 校验结果
 */
export const verifyPackageIntegritySync = (
  packageDir: string,
  expectedDigest: string,
): PackageIntegrityResult => {
  try {
    const stat = statSync(packageDir);
    if (!stat.isDirectory()) {
      return { status: 'missing', expectedDigest };
    }
  } catch (error) {
    if (isNotFoundError(error)) {
      return { status: 'missing', expectedDigest };
    }
    return {
      status: 'error',
      expectedDigest,
      error: resolveErrorMessage(error),
    };
  }
  try {
    const actualDigest = computePackageDigestSync(packageDir, {
      exclude: [PLUGIN_SIGNATURE_FILE],
    });
    return buildResult(actualDigest, expectedDigest);
  } catch (error) {
    return {
      status: 'error',
      expectedDigest,
      error: resolveErrorMessage(error),
    };
  }
};
