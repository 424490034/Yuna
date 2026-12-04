// info MCP 管理工具校验常量
// info 集中维护传输白名单、命令白名单、禁止参数、凭证字段与超时边界

import { BUILTIN_SEED } from '../seed';
import type { McpAdminTransport } from './types';

// info 模型侧允许的传输类型
export const ALLOWED_TRANSPORTS: readonly McpAdminTransport[] = [
  'stdio',
  'sse',
  'streamableHttp',
];

// info stdio 可执行白名单（禁止任意 shell 与本地脚本执行）
export const ALLOWED_COMMANDS = new Set([
  'npx',
  'uvx',
  'node',
  'python',
  'python3',
  'bun',
  'deno',
  'pnpm',
  'npm',
  'yarn',
  'docker',
  'gh',
]);

// info 需要包名参数的包管理器
export const PACKAGE_MANAGERS = new Set(['npx', 'uvx', 'pnpm', 'npm', 'yarn']);

// info 禁止的静默确认/脚本执行参数（小写比较）
export const FORBIDDEN_ARG_FLAGS = new Set([
  '-y',
  '--yes',
  '-f',
  '--force',
  '-c',
  '--call',
  '-e',
  '--eval',
  '--execute',
  '--shell',
  '--command',
  '--print',
  '--dangerous',
]);

// info shell 元字符集合（拒绝参数拼接与命令注入）
const SHELL_METACHARACTER_SET = new Set([';', '|', '&', '`', '$', '<', '>']);

/** 判断字符串是否包含控制字符或 shell 元字符 */
export function hasShellMetacharacter(value: string): boolean {
  for (const char of value) {
    if (char.charCodeAt(0) <= 0x1f || SHELL_METACHARACTER_SET.has(char)) {
      return true;
    }
  }
  return false;
}

// info 凭证字段（header/env 键命中即拒绝）
export const SENSITIVE_KEY_PATTERN =
  /(?:authorization|cookie|token|secret|password|passwd|api[-_]?key|private[-_]?key|credential)/i;

// info server 名称合法字符（字母数字与 _ . : -）
export const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,99}$/;

// info 内置保留名称（小写）
export const RESERVED_NAMES = new Set(BUILTIN_SEED.map((row) => row.name.toLowerCase()));

// info 默认握手超时
export const DEFAULT_TIMEOUT_MS = 60_000;

// info 超时下限
export const MIN_TIMEOUT_MS = 5_000;

// info 超时上限
export const MAX_TIMEOUT_MS = 120_000;
