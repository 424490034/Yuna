/**
 * pluginCompatibilityRuntime — 插件依赖兼容性判定与安装期拦截（有 IO）。
 *
 * 与纯核心的分工：核心只做「依赖 vs 已提供」的判定，本模块负责
 *   1. 从插件入口模块读取 `inject` 声明（数组或对象形态）
 *   2. 判定宿主服务面是否满足（客户端 UI 键按「不适用」处理）
 *   3. 供安装入口在落位前调用，不兼容即拒绝添加
 */
import { createRequire } from 'node:module';

import { aiLogger } from '../../../logger';
import { convertPluginManifest } from './cordis/pluginManifestConvert';
import {
  listDeclaredProvidedServiceKeys,
  readProvidedServiceKeys,
} from './cordis/cordisServiceCatalog';
import {
  evaluatePluginCompatibility,
  formatIncompatibleServicesError,
  type PluginCompatibilityResult,
} from './pluginCompatibilityCore';
import { isEntryInsidePluginRoot, resolvePluginEntryModulePath } from './pluginEntryResolve';

/** 本模块的 require 构造器（按绝对路径加载插件入口模块） */
const requireFromFile = createRequire(__filename);

/**
 * 从模块导出中归一 inject 声明为服务键数组
 *
 * @param raw 模块导出的 inject 值（数组或名称→配置映射）
 * @returns 服务键数组；不可读时 null
 */
function normalizeInjectExport(raw: unknown): string[] | null {
  if (Array.isArray(raw)) {
    return raw.filter((item): item is string => typeof item === 'string');
  }
  if (raw && typeof raw === 'object') {
    return Object.keys(raw as Record<string, unknown>);
  }
  return null;
}

/**
 * 读取插件声明的依赖服务键（读取失败返回 null，按「无声明」处理）
 *
 * @param pluginDir 插件目录
 * @returns 依赖服务键；无代码入口或读取失败时 null
 */
export function readPluginInjectSync(pluginDir: string): string[] | null {
  let converted: ReturnType<typeof convertPluginManifest>;
  try {
    converted = convertPluginManifest(pluginDir);
  } catch {
    return null;
  }
  if (converted.format !== 'dsh-bundle' || !converted.entryModule) {
    return null;
  }
  const entryPath = resolvePluginEntryModulePath(pluginDir, converted.entryModule);
  if (!entryPath) {
    return null;
  }
  if (!isEntryInsidePluginRoot(pluginDir, entryPath)) {
    return null;
  }
  try {
    // info 主进程为 CJS 构建，Node 24 支持 require 加载 ESM；仅取静态 inject 声明
    const mod = requireFromFile(entryPath) as {
      inject?: unknown;
      default?: { inject?: unknown };
    };
    return normalizeInjectExport(mod?.inject ?? mod?.default?.inject);
  } catch (error) {
    // info 入口不可求值（缺依赖/含顶层 await）：按无声明处理，交由激活期诊断兜底
    aiLogger.warn(
      `[ide-plugin] 读取插件依赖声明失败 ${pluginDir}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    return null;
  }
}

/**
 * 读取宿主可提供的服务键（运行时已就绪以实测集合为准，否则取声明集合）
 *
 * @returns 服务键数组
 */
function resolveHostProvidedServices(): string[] {
  const actual = readProvidedServiceKeys();
  return actual.length > 0 ? actual : listDeclaredProvidedServiceKeys();
}

/**
 * 判定插件目录的依赖兼容性
 *
 * @param pluginDir 插件目录
 * @returns 判定结果（无声明时视为兼容）
 */
export function checkPluginCompatibilityForDir(pluginDir: string): PluginCompatibilityResult {
  return evaluatePluginCompatibility({
    inject: readPluginInjectSync(pluginDir),
    providedServices: resolveHostProvidedServices(),
  });
}

/**
 * 安装前兼容性拦截：不兼容时返回可读错误信息
 *
 * @param pluginDir 待安装插件目录
 * @returns 不兼容错误信息；兼容时 null
 */
export function resolveInstallCompatibilityError(pluginDir: string): string | null {
  let result: PluginCompatibilityResult;
  try {
    result = checkPluginCompatibilityForDir(pluginDir);
  } catch (error) {
    aiLogger.warn(
      `[ide-plugin] 兼容性校验异常 ${pluginDir}: ${error instanceof Error ? error.message : String(error)}`,
    );
    return null;
  }
  if (result.compatible) {
    return null;
  }
  const message = formatIncompatibleServicesError(result.missingServices);
  aiLogger.warn(`[ide-plugin] 插件依赖服务缺失，已拒绝添加 ${pluginDir}: ${result.missingServices.join(', ')}`);
  return message;
}
