/**
 * pluginPreflightRuntime — 前置检查的运行时探测器（有 IO）。
 *
 * 与纯核心的分工：核心只做判定编排，本模块提供真实的
 * 命令 / 可执行文件 / 宿主服务探测，并读取插件的 preflight 声明。
 *
 * 口径：
 *   - 命令探测走 `where`（Windows）/ `which`（类 Unix），不执行目标命令本身
 *   - 可执行文件探测按绝对路径判存在，裸名按 PATH 查找
 *   - 服务探测读服务目录的「已提供」登记
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { aiLogger } from '../../../logger';
import { isClientUiServiceKey, listDeclaredProvidedServiceKeys, isServiceProvided } from './cordis/cordisServiceCatalog';
import { readPluginInjectSync } from './pluginCompatibilityRuntime';
import {
  parsePreflightSpecs,
  runPluginPreflight,
  type PluginPreflightDetectors,
  type PluginPreflightReport,
  type PluginPreflightCheckSpec,
} from './pluginPreflightCore';

/** 命令探测结果缓存（同进程内避免重复扫描 PATH） */
const commandProbeCache = new Map<string, boolean>();

/**
 * 判断命令是否存在于 PATH
 *
 * @param command 命令名
 * @returns 是否存在
 */
function hasCommand(command: string): boolean {
  const cached = commandProbeCache.get(command);
  if (cached !== undefined) {
    return cached;
  }
  let found = false;
  try {
    execFileSync(process.platform === 'win32' ? 'where' : 'which', [command], {
      stdio: 'ignore',
      timeout: 3000,
      windowsHide: true,
    });
    found = true;
  } catch {
    found = false;
  }
  commandProbeCache.set(command, found);
  return found;
}

/**
 * 判断可执行文件是否存在（绝对路径判文件，裸名走 PATH）
 *
 * @param executable 可执行文件名或绝对路径
 * @returns 是否存在
 */
function hasExecutable(executable: string): boolean {
  if (path.isAbsolute(executable)) {
    try {
      return fs.existsSync(executable) && fs.statSync(executable).isFile();
    } catch {
      return false;
    }
  }
  return hasCommand(executable);
}

/** 运行时探测器集合 */
const runtimeDetectors: PluginPreflightDetectors = {
  hasCommand,
  hasExecutable,
  // info 运行时未启动时以目录声明集合兜底（安装/启用入口先于插件加载）
  hasService: (service) =>
    isServiceProvided(service) || listDeclaredProvidedServiceKeys().includes(service),
  isClientOnlyService: (service) => isClientUiServiceKey(service),
};

/**
 * 读取插件清单中的 preflight 声明
 *
 * @param manifestPath 清单文件绝对路径
 * @returns 检查声明数组（读不到或非法时为空）
 */
export function readPluginPreflightSpecs(manifestPath: string): PluginPreflightCheckSpec[] {
  try {
    if (!fs.existsSync(manifestPath)) {
      return [];
    }
    const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8').replace(/^\uFEFF/, '')) as unknown;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return [];
    }
    return parsePreflightSpecs((raw as Record<string, unknown>).preflight);
  } catch (error) {
    aiLogger.warn(
      `[ide-plugin] preflight 声明解析失败 ${manifestPath}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    return [];
  }
}

/**
 * 对插件执行前置检查
 *
 * @param manifestPath 清单文件绝对路径
 * @returns 汇总报告
 */
export function runPluginPreflightForManifest(manifestPath: string): PluginPreflightReport {
  return runPluginPreflight(readPluginPreflightSpecs(manifestPath), runtimeDetectors);
}

/**
 * 对插件目录执行「依赖服务」前置检查（无清单 preflight 声明时的兜底）。
 *
 * 用于能力插件（cordis 包形态）：其依赖以 `inject` 声明，没有 preflight 段，
 * 因此运行时按依赖键逐一判定，客户端 UI 键按不适用处理。
 *
 * @param pluginDir 插件目录
 * @returns 汇总报告；无依赖声明时为空报告
 */
export function runPluginInjectedServicesPreflight(pluginDir: string): PluginPreflightReport {
  const inject = readPluginInjectSync(pluginDir);
  const specs: PluginPreflightCheckSpec[] = (inject ?? []).map((service) => ({
    kind: 'service',
    target: service,
  }));
  return runPluginPreflight(specs, runtimeDetectors);
}

/**
 * 清空命令探测缓存（环境变化或测试用）
 */
export function resetPreflightProbeCache(): void {
  commandProbeCache.clear();
}
