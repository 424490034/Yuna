import fs from 'node:fs';
import path from 'node:path';

import type { DisasmInstallHost } from './install';
import type { DisassemblerSettings } from './settings';

/** Ghidra 最低支持主版本 */
export const GHIDRA_MIN_VERSION = 12;
/** JDK 最低支持主版本 */
export const GHIDRA_MIN_JDK = 21;

/** Ghidra 就绪状态 */
export type GhidraReadinessState =
  | 'ready'
  | 'unsupported'
  | 'missing'
  | 'invalid'
  | 'jdk-missing';

/** Ghidra 安装来源 */
export type GhidraInstallSource = 'config' | 'env' | 'managed';

/** Ghidra 就绪探测结果 */
export interface GhidraReadiness {
  /** 状态 */
  state: GhidraReadinessState;
  /** 平台是否受支持 */
  supported: boolean;
  /** 安装目录 */
  installDir?: string;
  /** JDK 目录 */
  javaHome?: string;
  /** Ghidra 版本 */
  version?: string;
  /** 安装来源 */
  source?: GhidraInstallSource;
  /** 状态说明 */
  reason?: string;
}

/** Ghidra 平台支持范围 */
export function ghidraHostSupported(
  platform: NodeJS.Platform = process.platform,
  arch: NodeJS.Architecture = process.arch,
): boolean {
  return (
    ((platform === 'darwin' || platform === 'linux') && (arch === 'arm64' || arch === 'x64')) ||
    (platform === 'win32' && arch === 'x64')
  );
}

/** 读取文本文件，缺失时返回 undefined */
function readTextFile(file: string): string | undefined {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
}

/** 读取目录下的子目录，按版本倒序 */
function childDirs(parent: string): string[] {
  let names: string[];
  try {
    names = fs.readdirSync(parent);
  } catch {
    return [];
  }
  return names
    .sort((left, right) => right.localeCompare(left, undefined, { numeric: true }))
    .map((name) => path.join(parent, name))
    .filter((candidate) => {
      try {
        return fs.statSync(candidate).isDirectory();
      } catch {
        return false;
      }
    });
}

/** 解析 Ghidra 安装版本 */
export function parseGhidraVersion(installDir: string): string | undefined {
  const properties = readTextFile(path.join(installDir, 'Ghidra', 'application.properties'));
  const match = properties?.match(/^application\.version\s*=\s*(\S+)/m);
  return match ? match[1].trim() : undefined;
}

/** 判断目录是否为 Ghidra 12+ 且带 PyGhidra */
export function isGhidraInstallDir(installDir: string): boolean {
  const version = parseGhidraVersion(installDir);
  if (!version) {
    return false;
  }
  const major = Number(version.split(/[.\s-]/, 1)[0]);
  if (!Number.isFinite(major) || major < GHIDRA_MIN_VERSION) {
    return false;
  }
  return fs.existsSync(
    path.join(installDir, 'Ghidra', 'Features', 'PyGhidra', 'lib', 'PyGhidra.jar'),
  );
}

/** 判断 JDK 目录是否满足最低版本 */
export function isSuitableJdkHome(
  home: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  const release = readTextFile(path.join(home, 'release'));
  const version = release?.match(/^JAVA_VERSION="(\d+)/m);
  if (!version || Number(version[1]) < GHIDRA_MIN_JDK) {
    return false;
  }
  const executable = platform === 'win32' ? 'java.exe' : 'java';
  return fs.existsSync(path.join(home, 'bin', executable));
}

/** 在 PATH 中查找 java 并反推 JAVA_HOME */
function javaHomeFromPath(
  env: Record<string, string | undefined>,
  platform: NodeJS.Platform,
): string | undefined {
  const executable = platform === 'win32' ? 'java.exe' : 'java';
  const separator = platform === 'win32' ? ';' : ':';
  for (const entry of (env.PATH ?? '').split(separator)) {
    const dir = entry.trim();
    if (!dir) {
      continue;
    }
    const candidate = path.join(dir, executable);
    if (fs.existsSync(candidate)) {
      return path.dirname(path.dirname(candidate));
    }
  }
  return undefined;
}

/** 解析可用 JDK：JAVA_HOME 优先，其次受管目录，最后 PATH */
function resolveJavaHome(
  host: DisasmInstallHost,
  storeRoot: string,
): string | undefined {
  const configured = host.env.JAVA_HOME?.trim();
  if (configured && isSuitableJdkHome(configured, host.platform)) {
    return path.resolve(configured);
  }
  for (const candidate of childDirs(path.join(storeRoot, 'ghidra', 'jdk'))) {
    if (isSuitableJdkHome(candidate, host.platform)) {
      return candidate;
    }
  }
  return javaHomeFromPath(host.env, host.platform);
}

/** 在受管目录中定位 Ghidra 安装 */
function findManagedInstall(storeRoot: string): string | undefined {
  const managedRoot = path.join(storeRoot, 'ghidra');
  if (isGhidraInstallDir(managedRoot)) {
    return managedRoot;
  }
  return childDirs(managedRoot).find((candidate) => isGhidraInstallDir(candidate));
}

/** 组装已找到安装的就绪结果 */
function readyResult(params: {
  installDir: string;
  source: GhidraInstallSource;
  host: DisasmInstallHost;
  storeRoot: string;
}): GhidraReadiness {
  const version = parseGhidraVersion(params.installDir);
  const javaHome = resolveJavaHome(params.host, params.storeRoot);
  if (!javaHome) {
    return {
      state: 'jdk-missing',
      supported: true,
      installDir: params.installDir,
      version,
      source: params.source,
      reason: `Ghidra requires a JDK ${GHIDRA_MIN_JDK}+ (set JAVA_HOME or place a JDK under the managed jdk directory)`,
    };
  }
  return {
    state: 'ready',
    supported: true,
    installDir: params.installDir,
    javaHome,
    version,
    source: params.source,
  };
}

/** 解析 Ghidra 受管安装就绪状态 */
export function resolveGhidraReadiness(options: {
  /** 反汇编设置 */
  settings: DisassemblerSettings;
  /** 宿主信息 */
  host: DisasmInstallHost;
  /** 受管数据根目录 */
  storeRoot: string;
}): GhidraReadiness {
  const { settings, host, storeRoot } = options;
  if (!ghidraHostSupported(host.platform, host.arch)) {
    return {
      state: 'unsupported',
      supported: false,
      reason: `Ghidra does not support ${host.platform}/${host.arch}`,
    };
  }
  const explicit = settings.ghidraInstallDir.trim();
  if (explicit) {
    const installDir = path.resolve(explicit);
    if (isGhidraInstallDir(installDir)) {
      return readyResult({ installDir, source: 'config', host, storeRoot });
    }
    return {
      state: 'invalid',
      supported: true,
      reason: `configured Ghidra install ${installDir} is not a Ghidra ${GHIDRA_MIN_VERSION}+ install with PyGhidra`,
    };
  }
  const environment = host.env.GHIDRA_INSTALL_DIR?.trim();
  if (environment) {
    const installDir = path.resolve(environment);
    if (isGhidraInstallDir(installDir)) {
      return readyResult({ installDir, source: 'env', host, storeRoot });
    }
    return {
      state: 'invalid',
      supported: true,
      reason: `GHIDRA_INSTALL_DIR ${installDir} is not a Ghidra ${GHIDRA_MIN_VERSION}+ install with PyGhidra`,
    };
  }
  const managed = findManagedInstall(storeRoot);
  if (managed) {
    return readyResult({ installDir: managed, source: 'managed', host, storeRoot });
  }
  return {
    state: 'missing',
    supported: true,
    reason: `no Ghidra ${GHIDRA_MIN_VERSION}+ install found (set disassembler.ghidraInstallDir, $GHIDRA_INSTALL_DIR, or place one under ${path.join(storeRoot, 'ghidra')})`,
  };
}

