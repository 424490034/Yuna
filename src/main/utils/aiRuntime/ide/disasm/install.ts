import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { DisasmBackendId } from './backend';
import { resolveGhidraReadiness, type GhidraReadiness } from './ghidraInstall';
import type { DisassemblerBackendChoice, DisassemblerSettings } from './settings';
import { resolveDefaultStoreRoot } from './paths';

export { ghidraHostSupported } from './ghidraInstall';
export type { GhidraReadiness, GhidraReadinessState, GhidraInstallSource } from './ghidraInstall';

/** 安装探测依赖的宿主信息，便于测试注入 */
export interface DisasmInstallHost {
  /** 平台 */
  platform: NodeJS.Platform;
  /** 架构 */
  arch: NodeJS.Architecture;
  /** 环境变量 */
  env: Record<string, string | undefined>;
  /** 用户主目录 */
  home: string;
  /** 默认安装目录覆盖；提供后不再扫描平台默认目录 */
  defaultDirs?: readonly string[];
}

/** 后端可用性 */
export interface DisasmAvailability {
  /** IDA 安装目录（含 idalib） */
  ida?: string;
  /** Ghidra 是否就绪（安装、JDK 与平台均满足） */
  ghidra: boolean;
  /** Ghidra 就绪探测详情 */
  ghidraReadiness?: GhidraReadiness;
  /** Binary Ninja 安装目录（含核心库） */
  binja?: string;
}

/** 默认宿主信息 */
export function defaultInstallHost(): DisasmInstallHost {
  return {
    platform: process.platform,
    arch: process.arch,
    env: process.env,
    home: os.homedir(),
  };
}

/** 平台对应的 IDA idalib 文件名 */
function idalibName(platform: NodeJS.Platform): string {
  if (platform === 'darwin') {
    return 'libidalib.dylib';
  }
  if (platform === 'win32') {
    return 'idalib.dll';
  }
  return 'libidalib.so';
}

/** 目录下是否存在 idalib */
function hasIdalib(dir: string, platform: NodeJS.Platform): boolean {
  return fs.existsSync(path.join(dir, idalibName(platform)));
}

/** 读取目录下以指定前缀开头、按版本倒序的子目录 */
function childDirs(parent: string, prefix: string, suffix = ''): string[] {
  let names: string[];
  try {
    names = fs.readdirSync(parent);
  } catch {
    return [];
  }
  return names
    .filter((name) => name.toLowerCase().startsWith(prefix))
    .sort((left, right) => right.localeCompare(left, undefined, { numeric: true }))
    .map((name) => path.join(parent, name, suffix));
}

/** 读取每个 ida-config.json 中配置的安装目录 */
function configuredInstallDirs(host: DisasmInstallHost): string[] {
  const userDirs = (host.env.IDAUSR ?? '').split(path.delimiter).filter(Boolean);
  userDirs.push(
    host.platform === 'win32'
      ? path.join(host.env.APPDATA ?? path.join(host.home, 'AppData', 'Roaming'), 'Hex-Rays', 'IDA Pro')
      : path.join(host.home, '.idapro'),
  );
  const dirs: string[] = [];
  for (const userDir of userDirs) {
    try {
      const raw = fs.readFileSync(path.join(userDir, 'ida-config.json'), 'utf8');
      const config = JSON.parse(raw) as { Paths?: { 'ida-install-dir'?: unknown } };
      const dir = config.Paths?.['ida-install-dir'];
      if (typeof dir === 'string' && dir) {
        dirs.push(dir);
      }
    } catch {
      // 缺失或损坏的配置由后续候选兜底
    }
  }
  return dirs;
}

/** 各平台 IDA 默认安装目录 */
function defaultIdaDirs(host: DisasmInstallHost): string[] {
  if (host.defaultDirs) {
    return [...host.defaultDirs];
  }
  switch (host.platform) {
    case 'darwin':
      return [
        ...childDirs('/Applications', 'ida', 'Contents/MacOS'),
        ...childDirs(path.join(host.home, 'Applications'), 'ida', 'Contents/MacOS'),
      ];
    case 'win32':
      return childDirs(host.env.ProgramFiles ?? 'C:\\Program Files', 'ida');
    default:
      return [...childDirs(host.home, 'ida'), ...childDirs('/opt', 'ida')];
  }
}

/**
 * 定位带 idalib 的 IDA 安装目录；显式配置具有权威性。
 * 未配置时依次检查 $IDADIR、ida-config.json、平台默认目录。
 */
export function locateIdaInstall(
  configured: string | undefined,
  host: DisasmInstallHost = defaultInstallHost(),
): string | undefined {
  const explicit = configured?.trim();
  if (explicit) {
    return hasIdalib(explicit, host.platform) ? explicit : undefined;
  }
  const candidates = [
    host.env.IDADIR,
    ...configuredInstallDirs(host),
    ...defaultIdaDirs(host),
  ];
  return candidates.find(
    (dir): dir is string => typeof dir === 'string' && dir.length > 0 && hasIdalib(dir, host.platform),
  );
}

/** Binary Ninja 核心库文件名 */
function binjaCoreName(platform: NodeJS.Platform): string {
  if (platform === 'darwin') {
    return 'libbinaryninjacore.dylib';
  }
  if (platform === 'win32') {
    return 'binaryninjacore.dll';
  }
  return 'libbinaryninjacore.so.1';
}

/** 定位候选目录中的 Binary Ninja 核心库目录 */
function coreDir(candidate: string, platform: NodeJS.Platform): string | undefined {
  const library = binjaCoreName(platform);
  if (fs.existsSync(path.join(candidate, library))) {
    return candidate;
  }
  if (platform === 'darwin') {
    const bundled = path.join(candidate, 'Contents', 'MacOS');
    if (fs.existsSync(path.join(bundled, library))) {
      return bundled;
    }
  }
  return undefined;
}

/** Binary Ninja 用户目录 */
function binjaUserDir(host: DisasmInstallHost): string {
  const override = host.env.BN_USER_DIRECTORY;
  if (override) {
    return override;
  }
  switch (host.platform) {
    case 'darwin':
      return path.join(host.home, 'Library', 'Application Support', 'Binary Ninja');
    case 'win32':
      return path.join(host.env.APPDATA ?? path.join(host.home, 'AppData', 'Roaming'), 'Binary Ninja');
    default:
      return path.join(host.home, '.binaryninja');
  }
}

/** 读取 Binary Ninja lastrun 记录的安装目录 */
function binjaLastRunDir(host: DisasmInstallHost): string | undefined {
  try {
    const value = fs.readFileSync(path.join(binjaUserDir(host), 'lastrun'), 'utf8').trim();
    return value || undefined;
  } catch {
    return undefined;
  }
}

/** Binary Ninja 平台默认安装目录 */
function defaultBinjaDirs(host: DisasmInstallHost): string[] {
  if (host.defaultDirs) {
    return [...host.defaultDirs];
  }
  switch (host.platform) {
    case 'darwin':
      return [
        '/Applications/Binary Ninja.app',
        path.join(host.home, 'Applications', 'Binary Ninja.app'),
      ];
    case 'win32': {
      const localAppData = host.env.LOCALAPPDATA ?? path.join(host.home, 'AppData', 'Local');
      return [
        path.join(host.env.ProgramFiles ?? 'C:\\Program Files', 'Vector35', 'BinaryNinja'),
        path.join(localAppData, 'Vector35', 'BinaryNinja'),
        path.join(localAppData, 'Programs', 'Vector35', 'BinaryNinja'),
      ];
    }
    default:
      return [path.join(host.home, 'binaryninja')];
  }
}

/** 定位含核心库的 Binary Ninja 安装目录；显式配置具有权威性 */
export function locateBinjaInstall(
  configured: string | undefined,
  host: DisasmInstallHost = defaultInstallHost(),
): string | undefined {
  const explicit = configured?.trim();
  if (explicit) {
    return coreDir(explicit, host.platform);
  }
  const candidates = [
    host.env.BN_INSTALL_DIR,
    binjaLastRunDir(host),
    ...defaultBinjaDirs(host),
  ];
  for (const candidate of candidates) {
    if (!candidate) {
      continue;
    }
    const dir = coreDir(candidate, host.platform);
    if (dir) {
      return dir;
    }
  }
  return undefined;
}

/** Binary Ninja Python API 目录 */
export function binjaPythonDir(
  installDir: string,
  platform: NodeJS.Platform = process.platform,
): string {
  return platform === 'darwin'
    ? path.join(path.dirname(installDir), 'Resources', 'python')
    : path.join(installDir, 'python');
}

/** 解析当前环境的三后端可用性 */
export function resolveDisasmAvailability(options: {
  /** 反汇编设置 */
  settings: DisassemblerSettings;
  /** 宿主信息 */
  host?: DisasmInstallHost;
  /** 受管数据根目录 */
  storeRoot?: string;
}): DisasmAvailability {
  const host = options.host ?? defaultInstallHost();
  const storeRoot = path.resolve(options.storeRoot ?? resolveDefaultStoreRoot());
  const ghidraReadiness = resolveGhidraReadiness({
    settings: options.settings,
    host,
    storeRoot,
  });
  return {
    ida: locateIdaInstall(options.settings.idaInstallDir, host),
    ghidra: ghidraReadiness.state === 'ready',
    ghidraReadiness,
    binja: locateBinjaInstall(options.settings.binjaInstallDir, host),
  };
}

/** 判断某个后端当前是否可用 */
export function isBackendAvailable(
  backend: DisasmBackendId,
  availability: DisasmAvailability,
): boolean {
  switch (backend) {
    case 'ida':
      return availability.ida !== undefined;
    case 'ghidra':
      return availability.ghidra;
    case 'binja':
      return availability.binja !== undefined;
  }
}

/**
 * 解析实际服务后端：
 * - none 返回 undefined；
 * - auto 按 IDA → Ghidra 顺序，Binary Ninja 不参与；
 * - 显式选择不回落，缺失即 undefined。
 */
export function resolveActiveBackend(
  choice: DisassemblerBackendChoice,
  availability: DisasmAvailability,
): DisasmBackendId | undefined {
  if (choice === 'none') {
    return undefined;
  }
  if (choice === 'auto') {
    const order: readonly DisasmBackendId[] = ['ida', 'ghidra'];
    return order.find((backend) => isBackendAvailable(backend, availability));
  }
  return isBackendAvailable(choice, availability) ? choice : undefined;
}
