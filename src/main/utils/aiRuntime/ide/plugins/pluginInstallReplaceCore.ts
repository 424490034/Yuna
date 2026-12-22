/**
 * pluginInstallReplaceCore — 本地直装插件的目录落位执行（文件系统）。
 *
 * 本地直装与市场安装共用目标目录（<pluginsRoot>/<目录名>）；
 * 升级重装时按原子替换落位，确保旧版本遗留文件（例如新版本已丢弃的技能目录）不残留。
 * 源目录与目标目录相同时跳过复制（已在该位置的原地重装）。
 */
import path from 'node:path';

import {
  copyPathReplacing,
  copyPathReplacingWithAsyncValidationRetained,
  copyPathReplacingWithValidation,
} from './marketplaceReplace';
import type { RetainedDirectoryReplacement } from './marketplaceReplaceCore';

/** 本地直装落位计划 */
export interface LocalPluginInstallPlan {
  /** 是否需要复制（源与目标不同路径） */
  shouldCopy: boolean;
  /** 规范化后的目标目录 */
  targetDir: string;
}

/**
 * 计算本地直装落位计划：规范化源/目标路径，同路径不再复制。
 * @param sourceDir 源目录
 * @param targetDir 目标安装目录
 * @returns 落位计划
 */
export function planLocalPluginInstall(
  sourceDir: string,
  targetDir: string,
): LocalPluginInstallPlan {
  const resolvedSource = path.resolve(sourceDir);
  const resolvedTarget = path.resolve(targetDir);
  return { shouldCopy: resolvedSource !== resolvedTarget, targetDir: resolvedTarget };
}

/**
 * 本地直装目录落位：不同路径时按原子替换写入目标目录。
 * validate 在新副本提交前执行；失败只丢弃副本，旧目录保持不变。
 * @param sourceDir 源目录
 * @param targetDir 目标安装目录
 * @param validate 提交前校验（可选）
 */
export function materializeLocalPluginInstall(
  sourceDir: string,
  targetDir: string,
  validate?: (stagingPath: string) => void,
): void {
  const plan = planLocalPluginInstall(sourceDir, targetDir);
  if (plan.shouldCopy) {
    if (validate) {
      copyPathReplacingWithValidation(sourceDir, plan.targetDir, validate);
    } else {
      copyPathReplacing(sourceDir, plan.targetDir);
    }
    return;
  }
  validate?.(plan.targetDir);
}

/**
 * 本地直装目录落位（异步校验版）。
 * 提交前允许 await（安装期构建脚本）；失败只丢弃副本，旧目录保持不变。
 * @param sourceDir 源目录
 * @param targetDir 目标安装目录
 * @param validate 提交前异步校验
 */
export async function materializeLocalPluginInstallAsync(
  sourceDir: string,
  targetDir: string,
  validate: (stagingPath: string) => Promise<void>,
): Promise<RetainedDirectoryReplacement | undefined> {
  const plan = planLocalPluginInstall(sourceDir, targetDir);
  if (plan.shouldCopy) {
    return copyPathReplacingWithAsyncValidationRetained(sourceDir, plan.targetDir, validate);
  }
  await validate(plan.targetDir);
  return undefined;
}
