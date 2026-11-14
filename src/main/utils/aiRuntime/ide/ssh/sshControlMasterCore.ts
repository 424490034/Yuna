/**
 * SSH 连接复用（ControlMaster）参数生成核心。
 *
 * 口径：
 * - 只生成 OpenSSH 命令行参数，不建立真实连接；
 * - 复用意图来自 ssh_config（ControlMaster/ControlPath/ControlPersist），未声明意图时由调用方决定是否启用；
 * - 冲突与禁用均返回明确原因：平台不支持、配置禁用、用户参数已接管、端口转发冲突、套接字路径超限。
 */
import { mkdirSync } from 'node:fs';
import * as path from 'node:path';

import type { SshConfigDirectives } from './sshConfigCore';

/** 复用模式：omp 自建通道、沿用配置通道、禁用 */
export type SshControlMode = 'omp' | 'config' | 'disabled';

/** 禁用原因 */
export type SshControlDisabledReason =
  | 'platform'
  | 'config-disabled'
  | 'user-override'
  | 'forwarding-conflict'
  | 'control-path-too-long';

/** 参数生成结果 */
export interface SshControlPlan {
  /** 生效模式 */
  mode: SshControlMode;
  /** 追加到 ssh 命令行的参数 */
  args: string[];
  /** 禁用原因 */
  reason?: SshControlDisabledReason;
  /** 自建控制目录（仅 omp 模式） */
  controlDir?: string;
  /** 复用套接字路径 */
  controlPath?: string;
}

/** 参数生成入参 */
export interface BuildSshControlArgsParams {
  /** 用户主目录 */
  home: string;
  /** 运行平台 */
  platform?: NodeJS.Platform;
  /** 已按目标解析的 ssh_config 指令 */
  config?: SshConfigDirectives;
  /** profile 透传参数（用于识别用户已配置 ControlMaster） */
  extraArgs?: readonly string[];
  /** 是否配置了端口转发（复用连接无法按会话追加转发） */
  hasPortForwarding?: boolean;
  /** 自定义控制目录（测试注入） */
  controlDir?: string;
}

/** 默认复用保持时长（秒） */
const DEFAULT_CONTROL_PERSIST = '600';

/** 复用套接字文件名（`%C` 展开为 40 位连接摘要） */
const CONTROL_SOCKET_BASENAME = '%C.sock';

/** 套接字名占用字节：40 位摘要 + `.sock` */
const CONTROL_SOCKET_BYTES = 40 + '.sock'.length;

/** 建连临时后缀占用字节：`.` + 16 位随机串 */
const MUX_TEMP_SUFFIX_BYTES = 1 + 16;

/** 明确禁用的 ControlMaster 取值 */
const DISABLED_CONTROL_VALUES = new Set(['no', 'none', 'false']);

/**
 * 平台是否支持 OpenSSH 连接复用。
 * @param platform 运行平台
 * @returns 支持时 true
 */
export function supportsSshControlMaster(platform: NodeJS.Platform = process.platform): boolean {
  return platform !== 'win32';
}

/**
 * 控制目录能否容纳完整套接字路径（含建连临时后缀）。
 * @param controlDir 控制目录
 * @param platform 运行平台
 * @returns 未超出 sun_path 限制时 true
 */
export function controlPathFitsBudget(controlDir: string, platform: NodeJS.Platform): boolean {
  const sunPathLimit = platform === 'darwin' ? 104 : 108;
  const worstCase = Buffer.byteLength(controlDir, 'utf8') + 1 + CONTROL_SOCKET_BYTES + MUX_TEMP_SUFFIX_BYTES;
  return worstCase < sunPathLimit;
}

/** 用户参数中是否已显式配置 ControlMaster */
function hasUserControlMasterArgs(args: readonly string[]): boolean {
  for (let index = 0; index < args.length; index += 1) {
    const value = args[index].trim();
    const lower = value.toLowerCase();
    if (lower === '-o' && index + 1 < args.length && args[index + 1].trim().toLowerCase().startsWith('controlmaster')) {
      return true;
    }
    if (lower.startsWith('-ocontrolmaster') || lower.startsWith('-o=controlmaster')) return true;
    if (lower.startsWith('controlmaster=')) return true;
  }
  return false;
}

/**
 * ssh_config 是否表达了连接复用意图（启用 ControlMaster 或声明了 ControlPath）。
 * @param config 已解析指令
 * @returns 存在意图时 true
 */
export function hasSshControlIntent(config?: SshConfigDirectives): boolean {
  if (!config) return false;
  const master = config.controlMaster?.trim().toLowerCase();
  if (master && !DISABLED_CONTROL_VALUES.has(master)) return true;
  return Boolean(config.controlPath?.trim());
}

/**
 * 生成连接复用参数。
 * @param params 生成入参
 * @returns 复用计划
 */
export function buildSshControlArgs(params: BuildSshControlArgsParams): SshControlPlan {
  const platform = params.platform ?? process.platform;
  if (!supportsSshControlMaster(platform)) {
    return { mode: 'disabled', args: [], reason: 'platform' };
  }
  if (hasUserControlMasterArgs(params.extraArgs ?? [])) {
    return { mode: 'disabled', args: [], reason: 'user-override' };
  }
  const config = params.config;
  const master = config?.controlMaster?.trim();
  if (master && DISABLED_CONTROL_VALUES.has(master.toLowerCase())) {
    return { mode: 'disabled', args: [], reason: 'config-disabled' };
  }
  if (params.hasPortForwarding) {
    return { mode: 'disabled', args: [], reason: 'forwarding-conflict' };
  }

  const configuredPath = config?.controlPath?.trim();
  if (configuredPath) {
    return {
      mode: 'config',
      args: master ? [] : ['-o', 'ControlMaster=auto'],
      controlPath: configuredPath,
    };
  }

  const controlDir = params.controlDir ?? path.join(params.home, '.ssh', 'yuna-control');
  if (!controlPathFitsBudget(controlDir, platform)) {
    return { mode: 'disabled', args: [], reason: 'control-path-too-long' };
  }
  const controlPath = path.join(controlDir, CONTROL_SOCKET_BASENAME);
  const persist = config?.controlPersist?.trim() || DEFAULT_CONTROL_PERSIST;
  return {
    mode: 'omp',
    args: ['-o', 'ControlMaster=auto', '-o', `ControlPath=${controlPath}`, '-o', `ControlPersist=${persist}`],
    controlDir,
    controlPath,
  };
}

/**
 * 确保自建控制目录存在且为私有权限。
 * @param controlDir 控制目录
 * @returns 目录可用时 true
 */
export function ensureSshControlDir(controlDir: string): boolean {
  try {
    mkdirSync(controlDir, { recursive: true, mode: 0o700 });
    return true;
  } catch {
    return false;
  }
}
