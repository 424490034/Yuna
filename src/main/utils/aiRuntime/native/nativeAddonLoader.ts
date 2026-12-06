/**
 * 原生插件统一加载器：根目录解析、createRequire(.node) 加载、能力断言与版本探测。
 *
 * 直接加载平台 leaf 的 .node，绕开依赖 import.meta.dir 的 ESM 入口，
 * 因而在 Node / Electron 主进程内均可用；缺失导出按能力 fail-loud。
 */

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import {
  IdeNativesError,
  type NativeAddonInfo,
  type NativeApi,
  type NativeCapability,
} from './nativeTypes';

/** 主包 scope */
const CORE_SCOPE = '@yuna-platform';
/** 主包名 */
const CORE_PACKAGE = 'ide-natives';
/** 当前平台标签 */
const platformTag = `${process.platform}-${process.arch}`;
/** 当前平台 addon 文件名 */
const addonName = `yuna_natives.${platformTag}.node`;
/** 旧包 scope，仅用于诊断 */
const LEGACY_SCOPE = '@oh-my-pi';
/** 旧平台 leaf 目录名，仅用于诊断 */
const legacyLeafName = `pi-natives-${platformTag}`;

/** 各能力必须存在的导出 */
const REQUIRED_EXPORTS: Record<NativeCapability, readonly string[]> = {
  diff: ['diffLines', 'diffWords', 'diffLineRuns', 'structuredPatchHunks'],
  token: ['countTokens'],
  fs: ['grep', 'glob', 'search', 'hasMatch'],
};

/** 根目录解析入参 */
export interface NativeRootInput {
  cwd?: string;
  envRoot?: string;
  resourcesPath?: string;
}

/** 已加载模块 */
export interface LoadedNativeAddon {
  api: NativeApi;
  info: NativeAddonInfo;
}

/** 加载结果缓存 */
let cached: LoadedNativeAddon | null = null;
/** 测试注入值：undefined 未注入，null 模拟不可用 */
let injected: LoadedNativeAddon | null | undefined;
/** 加载失败缓存：本进程内不重复扫描文件系统 */
let failure: IdeNativesError | null = null;

/** 判断是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** 读取 Electron resources 目录 */
function readResourcesPath(): string | undefined {
  const value = (process as unknown as { resourcesPath?: unknown }).resourcesPath;
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/** 去重并保留顺序 */
function unique(list: string[]): string[] {
  return Array.from(new Set(list));
}

/** 返回当前平台内置 addon 候选路径 */
function addonCandidates(root: string): string[] {
  return [
    path.join(root, CORE_SCOPE, CORE_PACKAGE, 'native', addonName),
    path.join(root, CORE_SCOPE, `${CORE_PACKAGE}-${platformTag}`, addonName),
  ];
}

/** 返回旧布局候选目录，仅用于失败诊断 */
function legacyCandidateDirs(root: string): string[] {
  return [path.join(root, LEGACY_SCOPE, legacyLeafName)];
}

/** 汇总所有候选根下的期望路径，用于失败诊断 */
function describeCandidates(input: NativeRootInput): string {
  const primary: string[] = [];
  const legacy: string[] = [];
  for (const root of resolveNativeAddonRoots(input)) {
    primary.push(...addonCandidates(root));
    legacy.push(...legacyCandidateDirs(root));
  }
  return [...primary, ...legacy.map((dir) => `(旧布局，仅诊断) ${dir}`)].join('；');
}

/** 按优先级解析候选根目录 */
export function resolveNativeAddonRoots(input: NativeRootInput = {}): string[] {
  const envRoot = input.envRoot ?? process.env.YUNA_IDE_NATIVES_ROOT;
  const resourcesPath = input.resourcesPath ?? readResourcesPath();
  const cwd = input.cwd ?? process.cwd();
  const roots: string[] = [];
  if (envRoot) roots.push(envRoot);
  if (resourcesPath) roots.push(path.join(resourcesPath, 'ide', 'node_modules'));
  roots.push(path.join(cwd, 'build', 'ide', 'dist', 'node_modules'));
  roots.push(path.join(cwd, 'build', 'ide', 'vendor'));
  return unique(roots);
}

/** 解析当前平台的 .node 绝对路径 */
export function resolveNativeAddonPath(input: NativeRootInput = {}): { root: string | null; addonPath: string } | null {
  const manual = process.env.YUNA_IDE_NATIVES_ADDON;
  if (manual && fs.existsSync(manual)) {
    return { root: null, addonPath: manual };
  }
  for (const root of resolveNativeAddonRoots(input)) {
    for (const addonPath of addonCandidates(root)) {
      if (fs.existsSync(addonPath)) return { root, addonPath };
    }
  }
  return null;
}

/** 读取主包 package.json 版本 */
function readPackageVersion(root: string | null): string | null {
  if (!root) return null;
  const packageFiles = [
    path.join(root, CORE_SCOPE, CORE_PACKAGE, 'package.json'),
    path.join(root, LEGACY_SCOPE, 'pi-natives', 'package.json'),
  ];
  for (const packageFile of packageFiles) {
    try {
      const parsed: unknown = JSON.parse(fs.readFileSync(packageFile, 'utf8'));
      if (isRecord(parsed) && typeof parsed.version === 'string') return parsed.version;
    } catch {
      // 继续尝试下一个候选清单
    }
  }
  return null;
}

/** 优先读取 yuna 版本探测，旧探测仅作迁移兜底 */
function readBuildVersion(api: NativeApi): string | null {
  const probes = [api.__yunaNativesBuildVersion, api.__piNativesBuildVersion];
  for (const probe of probes) {
    if (typeof probe !== 'function') continue;
    try {
      const probed = probe.call(api);
      if (typeof probed === 'string' && probed.length > 0) return probed;
    } catch {
      // 单个探测失败时继续尝试下一个
    }
  }
  return null;
}

/** 计算版本并标记偏斜 */
function resolveVersion(api: NativeApi, fallback: string | null): { version: string | null; versionSkew: boolean } {
  let version = fallback;
  const probed = readBuildVersion(api);
  if (probed) version = probed;
  const expected = process.env.YUNA_IDE_NATIVES_EXPECTED_VERSION;
  return { version, versionSkew: Boolean(expected && version && expected !== version) };
}

/** 用注入模块补算版本信息 */
function withVersion(loaded: LoadedNativeAddon): LoadedNativeAddon {
  const { version, versionSkew } = resolveVersion(loaded.api, loaded.info.version);
  return { api: loaded.api, info: { ...loaded.info, version, versionSkew } };
}

/** 校验指定能力的必需导出，缺失即 fail-loud */
function assertCapability(api: NativeApi, capability: NativeCapability): void {
  const target = api as unknown as Record<string, unknown>;
  for (const name of REQUIRED_EXPORTS[capability]) {
    if (typeof target[name] !== 'function') {
      throw new IdeNativesError('Unavailable', `原生能力缺失：${capability}.${name}`);
    }
  }
}

/** 用 createRequire 直接加载 .node */
function requireAddon(addonPath: string): unknown {
  const requireFrom = createRequire(path.join(path.dirname(addonPath), 'noop.cjs'));
  return requireFrom(addonPath);
}

/** 解析并加载原生模块 */
function loadFromDisk(): LoadedNativeAddon {
  const resolved = resolveNativeAddonPath();
  if (!resolved) {
    throw new IdeNativesError('Unavailable', `未找到 ide-natives 原生 .node 产物：${describeCandidates({})}`);
  }
  let raw: unknown;
  try {
    raw = requireAddon(resolved.addonPath);
  } catch (error) {
    throw new IdeNativesError('Unavailable', `createRequire 加载原生插件失败：${resolved.addonPath}`, error);
  }
  if (!isRecord(raw)) {
    throw new IdeNativesError('Unavailable', '原生插件导出非对象');
  }
  const api = raw as unknown as NativeApi;
  const { version, versionSkew } = resolveVersion(api, readPackageVersion(resolved.root));
  return {
    api,
    info: {
      root: resolved.root,
      addonPath: resolved.addonPath,
      version,
      source: 'require',
      versionSkew,
    },
  };
}

/** 加载原生模块；失败在本进程内缓存 */
export function loadNativeAddon(): LoadedNativeAddon {
  if (injected !== undefined) {
    if (injected === null) {
      throw new IdeNativesError('Unavailable', '原生模块已被测试置为空');
    }
    return withVersion(injected);
  }
  if (cached) return cached;
  if (failure) throw failure;
  try {
    cached = loadFromDisk();
    return cached;
  } catch (error) {
    failure = error instanceof IdeNativesError
      ? error
      : new IdeNativesError('Unavailable', '原生模块加载失败', error);
    throw failure;
  }
}

/** 取指定能力的原生 API，缺失导出时 fail-loud */
export function getNativeApi(capability: NativeCapability): NativeApi {
  const loaded = loadNativeAddon();
  assertCapability(loaded.api, capability);
  return loaded.api;
}

/** 判断指定能力是否可用（加载或导出缺失返回 false） */
export function isNativeAvailable(capability: NativeCapability): boolean {
  try {
    getNativeApi(capability);
    return true;
  } catch {
    return false;
  }
}

/** 取已加载模块信息（不主动触发加载） */
export function getNativeAddonInfo(): NativeAddonInfo | null {
  if (injected !== undefined) {
    return injected ? withVersion(injected).info : null;
  }
  return cached?.info ?? null;
}

/** 测试注入原生模块；传 null 模拟不可用 */
export function setNativeAddonForTests(loaded: LoadedNativeAddon | null): void {
  injected = loaded;
  cached = null;
  failure = null;
}

/** 清理测试注入与缓存 */
export function resetNativeAddonForTests(): void {
  injected = undefined;
  cached = null;
  failure = null;
}
