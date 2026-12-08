// info Yuna Browser Relay 扩展升级判定：脚本版本戳、版本比较、能力协商与升级动作规划
// info 本文件不依赖 Electron 与文件系统，便于主进程、worker 共用并单独测试

import { MIN_RELAY_EXTENSION_PROTOCOL, normalizeRelayVersion } from './browserRelayState';

export { MIN_RELAY_EXTENSION_PROTOCOL } from './browserRelayState';

/** 扩展自更新能力的最低版本（该版本起可响应重载请求） */
export const RELAY_EXTENSION_RELOAD_MIN_VERSION = '18.13.0';

/** 匹配脚本顶部的版本与构建戳声明 */
/** 字符串字面量（单引号或双引号） */
const QUOTED_LITERAL = String.raw`(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')`;

/** 匹配脚本内版本常量行（任意位置，兼容单/双引号） */
const SCRIPT_VERSION_LITERAL_PATTERN = new RegExp(
  String.raw`^[ \t]*const[ \t]+OMP_INSTALL_VERSION[ \t]*=[ \t]*(${QUOTED_LITERAL})[ \t]*;?[ \t]*`,
  'm',
);

/** 匹配脚本内构建常量行（任意位置，兼容单/双引号） */
const SCRIPT_BUILD_LITERAL_PATTERN = new RegExp(
  String.raw`^[ \t]*const[ \t]+OMP_INSTALL_BUILD[ \t]*=[ \t]*(${QUOTED_LITERAL})[ \t]*;?[ \t]*\r?\n?`,
  'm',
);

/** 解析字符串字面量（单引号走轻量解码，双引号走 JSON） */
function parseStringLiteral(literal: string): string | undefined {
  if (literal.startsWith('"')) {
    try {
      const value: unknown = JSON.parse(literal);
      return typeof value === 'string' ? value : undefined;
    } catch {
      return undefined;
    }
  }
  return literal.slice(1, -1).replace(/\\'/g, "'").replace(/\\\\/g, '\\');
}

/** 仅匹配版本戳行（未提供构建标识时保留脚本原有构建行） */


/** 扩展脚本盖章信息 */
export interface RelayExtensionStamp {
  /** 引擎版本 */
  version: string;
  /** 应用构建标识（旧脚本缺失） */
  build?: string;
}

/** 升级动作 */
export type RelayExtensionUpgradeAction = 'none' | 'upgrade' | 'reload' | 'reinstall';

/** 升级判定输入 */
export interface RelayExtensionUpgradeInput {
  /** 当前引擎版本 */
  engineVersion: string;
  /** 当前应用构建标识（与版本共同驱动重写/重载） */
  engineBuild?: string;
  /** 安装目录中的版本（脚本戳优先，缺省取清单） */
  installedVersion?: string;
  /** 安装目录中的构建标识（旧脚本缺失） */
  installedBuild?: string;
  /** 正在运行的扩展版本（relay 探活上报） */
  runningVersion?: string;
  /** 正在运行的扩展构建标识（relay 探活可上报时） */
  runningBuild?: string;
  /** 扩展是否已连接 */
  connected: boolean;
  /** relay 上报的发现协议版本 */
  relayProtocol?: number;
  /** 扩展上报的发现协议版本 */
  extensionProtocol?: number;
}

/** 升级判定结果 */
export interface RelayExtensionUpgradePlan {
  /** 建议动作 */
  action: RelayExtensionUpgradeAction;
  /** 判定原因 */
  reason: string;
  /** 安装文件是否落后于引擎 */
  installedOutdated: boolean;
  /** 安装文件构建是否落后于引擎 */
  installedBuildOutdated: boolean;
  /** 运行中的扩展是否落后于引擎 */
  runningOutdated: boolean;
  /** 运行中的扩展构建是否落后于引擎 */
  runningBuildOutdated: boolean;
  /** 扩展是否支持自更新重载 */
  reloadCapable: boolean;
  /** 扩展发现协议是否兼容 */
  protocolCompatible: boolean;
  /** 是否可交由 relay 原地改写并自动重载 */
  autoReload: boolean;
}

/** 解析脚本顶部的版本与构建戳 */
export function parseRelayExtensionScriptStamp(
  script: string,
): RelayExtensionStamp | undefined {
  const versionMatch = SCRIPT_VERSION_LITERAL_PATTERN.exec(script);
  if (!versionMatch) {
    return undefined;
  }
  const version = parseStringLiteral(versionMatch[1]);
  if (version === undefined || version.trim().length === 0) {
    return undefined;
  }
  const buildMatch = SCRIPT_BUILD_LITERAL_PATTERN.exec(script);
  const build = buildMatch ? parseStringLiteral(buildMatch[1]) : undefined;
  return {
    version: version.trim(),
    ...(build && build.trim().length > 0 ? { build: build.trim() } : {}),
  };
}

/** 解析脚本顶部的引擎版本戳 */
export function parseRelayExtensionScriptVersion(script: string): string | undefined {
  return parseRelayExtensionScriptStamp(script)?.version;
}

/** 为扩展脚本盖章引擎版本与构建标识（已有版本戳时原位替换） */
export function stampRelayExtensionScript(
  script: string,
  engineVersion: string,
  engineBuild?: string,
): string {
  const versionLine = `const OMP_INSTALL_VERSION = ${JSON.stringify(engineVersion)};`;
  let next = SCRIPT_VERSION_LITERAL_PATTERN.test(script)
    ? script.replace(SCRIPT_VERSION_LITERAL_PATTERN, versionLine)
    : `${versionLine}\n${script}`;
  if (engineBuild) {
    const buildLine = `const OMP_INSTALL_BUILD = ${JSON.stringify(engineBuild)};`;
    next = SCRIPT_BUILD_LITERAL_PATTERN.test(next)
      ? next.replace(SCRIPT_BUILD_LITERAL_PATTERN, `${buildLine}\n`)
      : next.replace(versionLine, `${versionLine}\n${buildLine}`);
  }
  return next;
}

/** 解析点分版本号；非纯数字版本返回 null */
export function parseRelayVersionParts(version: string | undefined): number[] | null {
  const normalized = normalizeRelayVersion(version);
  if (!/^\d+(?:\.\d+)*$/.test(normalized)) {
    return null;
  }
  return normalized.split('.').map((part) => Number.parseInt(part, 10));
}

/** 比较两个版本号：左小返回 -1，相等返回 0，左大返回 1；任一侧不可解析按相等处理 */
export function compareRelayExtensionVersions(
  left: string | undefined,
  right: string | undefined,
): number {
  const leftParts = parseRelayVersionParts(left);
  const rightParts = parseRelayVersionParts(right);
  if (!leftParts || !rightParts) {
    return 0;
  }
  const length = Math.max(leftParts.length, rightParts.length);
  for (let index = 0; index < length; index += 1) {
    const leftValue = leftParts[index] ?? 0;
    const rightValue = rightParts[index] ?? 0;
    if (leftValue !== rightValue) {
      return leftValue < rightValue ? -1 : 1;
    }
  }
  return 0;
}

/** 判断左侧版本是否严格早于右侧版本 */
export function isRelayExtensionVersionOlder(
  version: string | undefined,
  than: string | undefined,
): boolean {
  return compareRelayExtensionVersions(version, than) < 0;
}

/** 扩展发现协议是否兼容（relay 未上报协议时视为未知兼容） */
function isProtocolCompatible(input: RelayExtensionUpgradeInput): boolean {
  if (!input.connected || input.extensionProtocol === undefined) {
    return true;
  }
  return input.extensionProtocol >= MIN_RELAY_EXTENSION_PROTOCOL;
}

/** 运行中的扩展是否支持自更新重载 */
function isReloadCapable(input: RelayExtensionUpgradeInput): boolean {
  if (!input.connected || !input.runningVersion) {
    return false;
  }
  return !isRelayExtensionVersionOlder(
    input.runningVersion,
    RELAY_EXTENSION_RELOAD_MIN_VERSION,
  );
}

/**
 * 规划扩展升级动作（版本 + 构建双驱动）：
 * - 未安装或协议不兼容 -> reinstall
 * - 安装文件版本/构建落后且扩展可自更新 -> upgrade + autoReload
 * - 安装文件落后但扩展不可自更新 -> upgrade（应用侧改写，提示手动重载）
 * - 安装文件已新但运行中仍是旧版本/旧构建 -> reload（提示重载）
 * - 安装文件版本比引擎更新 -> none（不降级）
 */
export function planRelayExtensionUpgrade(
  input: RelayExtensionUpgradeInput,
): RelayExtensionUpgradePlan {
  const protocolCompatible = isProtocolCompatible(input);
  const reloadCapable = isReloadCapable(input);
  const installedOutdated = isRelayExtensionVersionOlder(
    input.installedVersion,
    input.engineVersion,
  );
  const installedNewer = isRelayExtensionVersionOlder(
    input.engineVersion,
    input.installedVersion,
  );
  const engineBuild = input.engineBuild?.trim();
  const hasEngineBuild = !!engineBuild;
  // info 安装构建与引擎构建不一致（旧脚本缺失构建也视为需重写一次）
  const installedBuildOutdated =
    hasEngineBuild &&
    (input.installedBuild === undefined || input.installedBuild !== engineBuild);
  const runningOutdated =
    input.connected &&
    input.runningVersion !== undefined &&
    isRelayExtensionVersionOlder(input.runningVersion, input.engineVersion);
  const runningBuildOutdated =
    hasEngineBuild &&
    input.connected &&
    input.runningBuild !== undefined &&
    input.runningBuild !== engineBuild;
  const runningUnknown = input.connected && !input.runningVersion;

  /** 基础结果 */
  const base = {
    installedOutdated,
    installedBuildOutdated,
    runningOutdated,
    runningBuildOutdated,
    reloadCapable,
    protocolCompatible,
    autoReload: false,
  };

  if (!input.engineVersion) {
    return { ...base, action: 'none', reason: 'engine-version-unknown' };
  }
  if (!input.installedVersion) {
    return { ...base, action: 'reinstall', reason: 'extension-not-installed' };
  }
  if (!protocolCompatible) {
    return { ...base, action: 'reinstall', reason: 'extension-protocol-incompatible' };
  }
  if (installedNewer) {
    return { ...base, action: 'none', reason: 'installed-newer' };
  }
  if (!installedOutdated && !installedBuildOutdated) {
    if (runningOutdated) {
      return { ...base, action: 'reload', reason: 'extension-running-older' };
    }
    if (runningBuildOutdated) {
      return { ...base, action: 'reload', reason: 'extension-running-build-changed' };
    }
    if (runningUnknown) {
      return { ...base, action: 'reload', reason: 'extension-running-unstamped' };
    }
    return { ...base, action: 'none', reason: 'in-sync' };
  }
  const autoReload = input.connected && reloadCapable;
  const reason = !installedOutdated
    ? input.installedBuild === undefined
      ? 'installed-build-missing'
      : 'installed-build-changed'
    : autoReload
      ? 'installed-older-reloadable'
      : 'installed-older';
  return {
    ...base,
    action: 'upgrade',
    reason,
    autoReload,
  };
}
