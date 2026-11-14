/**
 * SSH 跳板与连接参数合并核心。
 *
 * 口径：
 * - ssh_config 已解析出的 ProxyJump/ProxyCommand/User/Port/IdentityFile 传入执行链路；
 * - Profile 显式配置优先于 ssh_config；未提供配置时输出与原有命令行完全一致；
 * - 所有值只作为独立 argv 透传，不做 shell 拼接；以 `-` 开头或含控制字符的值直接丢弃，防选项注入。
 */
import type { SshConfigDirectives } from './sshConfigCore';

/** 显式连接参数（来自 Terminal Profile） */
export interface SshExplicitConnectionConfig {
  /** 显式代理命令 */
  proxyCommand?: string;
  /** 显式跳板 */
  proxyJump?: string;
  /** 显式登录用户 */
  user?: string;
  /** 显式端口（22 视为未覆盖） */
  port?: number;
  /** 显式身份文件 */
  identityFiles?: readonly string[];
}

/** 合并后的有效连接参数 */
export interface SshEffectiveConnectionConfig {
  proxyCommand?: string;
  proxyJump?: string;
  user?: string;
  port?: number;
  identityFiles: string[];
}

/** 合并入参 */
export interface MergeSshConnectionConfigParams {
  /** ssh_config 解析结果 */
  config?: SshConfigDirectives;
  /** Profile 显式配置 */
  explicit?: SshExplicitConnectionConfig;
}

/** 是否包含控制字符（含换行/制表/空字节） */
function hasControlChars(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/**
 * 校验单个参数值是否可安全作为 ssh 选项透传。
 * @param value 原始值
 * @returns 安全时返回裁剪后的值，否则 undefined
 */
export function sanitizeSshOptionValue(value: string | undefined): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('-')) return undefined;
  if (hasControlChars(trimmed)) return undefined;
  return trimmed;
}

/** 校验端口 */
function sanitizeSshPort(port: number | undefined): number | undefined {
  if (typeof port !== 'number' || !Number.isInteger(port)) return undefined;
  if (port <= 0 || port > 65535) return undefined;
  return port;
}

/** 规整身份文件列表（去空、去重、拒绝控制字符） */
function sanitizeIdentityFiles(files: readonly string[] | undefined): string[] {
  if (!files) return [];
  const result: string[] = [];
  for (const file of files) {
    if (typeof file !== 'string') continue;
    const trimmed = file.trim();
    if (!trimmed || trimmed.startsWith('-') || hasControlChars(trimmed)) continue;
    if (!result.includes(trimmed)) result.push(trimmed);
  }
  return result;
}

/**
 * 合并显式参数与 ssh_config 指令。
 * @param params 合并入参
 * @returns 有效连接参数
 */
export function mergeSshConnectionConfig(
  params: MergeSshConnectionConfigParams,
): SshEffectiveConnectionConfig {
  const { config, explicit } = params;
  const explicitIdentity = sanitizeIdentityFiles(explicit?.identityFiles);
  const configIdentity = sanitizeIdentityFiles(config?.identityFile);
  const explicitPort = sanitizeSshPort(explicit?.port);
  const configPort = sanitizeSshPort(config?.port);
  // info 显式端口 22 视为默认值，允许 ssh_config 端口接管
  const port = explicitPort && explicitPort !== 22 ? explicitPort : configPort ?? explicitPort;
  return {
    proxyCommand:
      sanitizeSshOptionValue(explicit?.proxyCommand) ??
      sanitizeSshOptionValue(config?.proxyCommand),
    proxyJump:
      sanitizeSshOptionValue(explicit?.proxyJump) ??
      normalizeProxyJump(config?.proxyJump),
    user:
      sanitizeSshOptionValue(explicit?.user) ??
      sanitizeSshOptionValue(config?.user),
    port,
    identityFiles: explicitIdentity.length > 0 ? explicitIdentity : configIdentity,
  };
}

/** ProxyJump 取值规整（none 表示禁用跳板） */
function normalizeProxyJump(value: string | undefined): string | undefined {
  const safe = sanitizeSshOptionValue(value);
  if (!safe) return undefined;
  return safe.toLowerCase() === 'none' ? undefined : safe;
}
