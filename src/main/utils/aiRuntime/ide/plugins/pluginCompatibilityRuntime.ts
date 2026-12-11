/**
 * pluginCompatibilityRuntime — 插件依赖兼容性判定与安装期拦截（有 IO）。
 *
 * 与纯核心的分工：核心只做「依赖 vs 已提供」的判定，本模块负责
 *   1. 从插件入口模块读取 `inject` 声明（数组或对象形态）
 *   2. 判定宿主服务面是否满足（客户端 UI 键按「不适用」处理）
 *   3. 供安装入口在落位前调用，不兼容即拒绝添加
 */
import fs from 'node:fs';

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

/**
 * 从入口源码静态提取 inject 声明（**不执行**插件模块）
 *
 * 关键约束：不能在此对插件模块做 `require()`。Node 24 支持 `require(ESM)`，但被
 * require 过的模块会停留在「已 require」状态，Loader 之后真正 `import` 同一模块会抛
 * “Unexpected status of a module that is imported again after being required. Status = 0”，
 * 结果是插件永久无法激活（且错误被 Loader 吞掉，只表现为 fiber 不存在）。
 *
 * `inject` 是纯静态声明，源码扫描既能覆盖生态常见写法（数组 / 对象字面量），
 * 也不引入任何加载副作用；扫描不到时按「无声明」处理（激活期诊断兜底）。
 *
 * @param entryPath 入口文件绝对路径
 * @returns 服务键数组；扫描不到时 null
 */
function readInjectFromSource(entryPath: string): string[] | null {
  let source: string;
  try {
    source = fs.readFileSync(entryPath, 'utf8');
  } catch {
    return null;
  }
  const arrayMatch = /(?:export\s+)?(?:const|let|var)\s+inject\s*=\s*\[([^\]]*)\]/.exec(source);
  if (arrayMatch) {
    return [...arrayMatch[1].matchAll(/['"`]([^'"`]+)['"`]/g)].map((match) => match[1] ?? '').filter(Boolean);
  }
  const objectMatch = /(?:export\s+)?(?:const|let|var)\s+inject\s*=\s*\{([^}]*)\}/.exec(source);
  if (objectMatch) {
    return [...objectMatch[1].matchAll(/([A-Za-z_$][\w$]*)\s*:/g)].map((match) => match[1] ?? '').filter(Boolean);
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
    // info 只读源码提取 inject：不得 require 插件模块（会污染 ESM 模块状态，见上方说明）
    return readInjectFromSource(entryPath);
  } catch (error) {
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
