// info Browser Relay v2 原生主机启动器：Windows 可执行启动器探测、启动配置与跨平台脚本生成
// info Windows 优先使用随包可执行文件，缺失时才回退命令脚本并提示兼容性风险

import { access } from 'node:fs/promises';
import path from 'node:path';

/** 原生主机启动器类型 */
export type RelayNativeHostLauncherKind = 'exe' | 'cmd' | 'sh';

/** Windows 可执行启动器文件名 */
export const RELAY_NATIVE_HOST_EXE_LAUNCHER = 'yuna-browser-relay-host.exe';

/** Windows 命令启动器文件名 */
export const RELAY_NATIVE_HOST_CMD_LAUNCHER = 'yuna-browser-relay-host.cmd';

/** POSIX 启动器文件名 */
export const RELAY_NATIVE_HOST_SH_LAUNCHER = 'yuna-browser-relay-host';

/** Windows 可执行启动器配置文件名 */
export const RELAY_NATIVE_HOST_LAUNCHER_CONFIG = 'launcher.conf';

/** Windows 命令启动器兼容性警告 */
export const RELAY_NATIVE_HOST_CMD_WARNING =
  'Windows 上的 Chrome/Edge 需要可执行文件作为原生主机，.cmd 启动器可能无法被接受；请随包提供 yuna-browser-relay-host.exe。';

/** 启动器规划输入 */
export interface RelayNativeHostLauncherPlanInput {
  /** 目标平台 */
  platform: NodeJS.Platform;
  /** 脚本源目录 */
  sourceDir: string;
  /** 目标架构 */
  arch?: string;
  /** 文件存在检查 */
  exists?: (target: string) => Promise<boolean> | boolean;
}

/** 启动器规划结果 */
export interface RelayNativeHostLauncherPlan {
  /** 启动器类型 */
  kind: RelayNativeHostLauncherKind;
  /** 启动器文件名 */
  filename: string;
  /** 随包可执行文件路径 */
  bundledExePath?: string;
}

/** 判断文件是否存在 */
async function defaultExists(target: string): Promise<boolean> {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

/** 解析随包 Windows 可执行启动器候选路径 */
export function resolveRelayNativeHostExeLauncherCandidates(input: {
  sourceDir: string;
  platform?: NodeJS.Platform;
  arch?: string;
}): string[] {
  const platform = input.platform ?? process.platform;
  if (platform !== 'win32') {
    return [];
  }
  const arch = input.arch ?? process.arch;
  return [
    path.join(input.sourceDir, 'bin', `win32-${arch}`, RELAY_NATIVE_HOST_EXE_LAUNCHER),
    path.join(input.sourceDir, RELAY_NATIVE_HOST_EXE_LAUNCHER),
  ];
}

/** 规划启动器类型与文件名 */
export async function planRelayNativeHostLauncher(
  input: RelayNativeHostLauncherPlanInput,
): Promise<RelayNativeHostLauncherPlan> {
  if (input.platform !== 'win32') {
    return { kind: 'sh', filename: RELAY_NATIVE_HOST_SH_LAUNCHER };
  }
  const exists = input.exists ?? defaultExists;
  for (const candidate of resolveRelayNativeHostExeLauncherCandidates(input)) {
    if (await exists(candidate)) {
      return {
        kind: 'exe',
        filename: RELAY_NATIVE_HOST_EXE_LAUNCHER,
        bundledExePath: candidate,
      };
    }
  }
  return { kind: 'cmd', filename: RELAY_NATIVE_HOST_CMD_LAUNCHER };
}

/** 生成 Windows 可执行启动器配置 */
export function buildRelayNativeHostLauncherConfig(input: {
  executablePath: string;
  runAsNode?: boolean;
}): string {
  return [
    `node=${input.executablePath}`,
    `runAsNode=${input.runAsNode === false ? 0 : 1}`,
    '',
  ].join('\n');
}

/** 生成 Windows 命令或 POSIX 启动器文本 */
export function buildRelayNativeHostLauncher(
  platform: NodeJS.Platform,
  executablePath: string,
  scriptPath: string,
): string {
  if (platform === 'win32') {
    const exe = executablePath.replace(/%/g, '%%');
    const script = scriptPath.replace(/%/g, '%%');
    return `@echo off\r\nsetlocal DisableDelayedExpansion\r\nset "ELECTRON_RUN_AS_NODE=1"\r\n"${exe}" "${script}" %*\r\nexit /b %errorlevel%\r\n`;
  }
  const quote = (value: string): string => `'${value.replace(/'/g, `'\\''`)}'`;
  return `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec ${quote(executablePath)} ${quote(scriptPath)} "$@"\n`;
}
