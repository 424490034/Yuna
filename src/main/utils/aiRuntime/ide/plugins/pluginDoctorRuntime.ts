/**
 * pluginDoctorRuntime — 插件诊断的运行时编排（有 IO）。
 *
 * 与纯核心的分工：核心只做结论归类，本模块负责采集四类证据：
 *   清单识别 / 依赖服务 / 环境前置 / 激活态，然后交给核心生成报告。
 */
import path from 'node:path';

import { aiLogger } from '../../../logger';
import { convertPluginManifest } from './cordis/pluginManifestConvert';
import { isRecognizedPluginDirectorySync } from './pluginFs';
import { checkPluginCompatibilityForDir } from './pluginCompatibilityRuntime';
import {
  runPluginInjectedServicesPreflight,
  runPluginPreflightForManifest,
} from './pluginPreflightRuntime';
import { readPluginDirSnapshotForDiscovery } from './pluginDirSnapshot';
import { listPluginActivationFailures, listPluginActivations } from './pluginRuntimeController';
import { buildPluginDoctorReport, type PluginDoctorReport } from './pluginDoctorCore';
import { scanDshPluginCompatibilityLimitations } from './pluginCompatibilityLimitations';
import type { PluginPreflightReport } from './pluginPreflightCore';

/** 空前置报告（清单无声明且无依赖时的缺省） */
const EMPTY_PREFLIGHT: PluginPreflightReport = {
  blocked: false,
  results: [],
  blockingReasons: [],
  notApplicableReasons: [],
};

/**
 * 采集插件的前置检查报告（清单声明优先，其后按 inject 兜底）
 *
 * @param installDir 插件目录
 * @returns 前置报告
 */
function collectPreflight(installDir: string): PluginPreflightReport {
  let manifestPath = path.join(installDir, 'async.plugin.json');
  try {
    const snapshot = readPluginDirSnapshotForDiscovery(installDir);
    if (snapshot.manifestPath) {
      manifestPath = snapshot.manifestPath;
    }
  } catch {
    // info 快照不可读时按约定清单路径回落
  }
  const declared = runPluginPreflightForManifest(manifestPath);
  if (declared.results.length > 0) {
    return declared;
  }
  const injected = runPluginInjectedServicesPreflight(installDir);
  return injected.results.length > 0 ? injected : EMPTY_PREFLIGHT;
}

/**
 * 诊断单个插件
 *
 * @param installDir 插件安装目录
 * @returns 诊断报告
 */
export function diagnosePluginDirectory(installDir: string): PluginDoctorReport {
  const resolved = path.resolve(installDir);
  let manifest: {
    recognized: boolean;
    format: string | null;
    entryModule: string | null;
    error?: string;
  };
  try {
    const converted = convertPluginManifest(resolved);
    manifest = {
      recognized: isRecognizedPluginDirectorySync(resolved),
      format: converted.format,
      entryModule: converted.entryModule,
    };
  } catch (error) {
    manifest = {
      recognized: isRecognizedPluginDirectorySync(resolved),
      format: null,
      entryModule: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }

  const services = checkPluginCompatibilityForDir(resolved);
  const preflight = collectPreflight(resolved);

  // info 激活态取自运行时记录；失败原因优先取失败表
  const activation = listPluginActivations().find(
    (record) => path.resolve(record.installDir) === resolved,
  );
  const failure = listPluginActivationFailures().find(
    (record) => path.resolve(record.installDir) === resolved,
  );
  const activationState = failure
    ? { active: false, error: failure.error }
    : {
        active: Boolean(activation),
        ...(activation
          ? {}
          : { error: '插件未启用或激活失败（可在插件列表启用后重试）' }),
      };

  if (!activation && failure) {
    aiLogger.info(`[ide-plugin] 诊断记录到激活失败 ${resolved}: ${failure.error}`);
  }

  const compatibilityLimitations = scanDshPluginCompatibilityLimitations(resolved);

  return buildPluginDoctorReport({
    installDir: resolved,
    manifest,
    services: {
      missingServices: services.missingServices,
      clientOnlyServices: services.clientOnlyServices,
    },
    preflight: {
      blocked: preflight.blocked,
      blockingReasons: preflight.blockingReasons,
      notApplicableReasons: preflight.notApplicableReasons,
    },
    compatibility: { limitations: compatibilityLimitations },
    activation: activationState,
  });
}

/**
 * 批量诊断插件目录（只保留非正常项可另行筛选）
 *
 * @param installDirs 插件目录列表
 * @returns 诊断报告列表
 */
export function diagnosePluginDirectories(installDirs: readonly string[]): PluginDoctorReport[] {
  return installDirs.map((dir) => diagnosePluginDirectory(dir));
}
