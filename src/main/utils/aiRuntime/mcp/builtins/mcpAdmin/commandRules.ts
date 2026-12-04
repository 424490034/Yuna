// info MCP 管理工具命令与凭证字段校验
// info 收敛 stdio 命令白名单、参数禁止项与 header/env 凭证键

import {
  ALLOWED_COMMANDS,
  FORBIDDEN_ARG_FLAGS,
  PACKAGE_MANAGERS,
  SHELL_METACHARACTERS,
  SENSITIVE_KEY_PATTERN,
} from './constants';

// info 归一字符串映射（非字符串值丢弃）
export function toStringMap(value: Record<string, string> | undefined): Record<string, string> {
  if (!value || typeof value !== 'object') {
    return {};
  }
  const out: Record<string, string> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === 'string') {
      out[key] = item;
    }
  }
  return out;
}

// info 判断参数是否命中静默确认/脚本执行
function isForbiddenArg(raw: string): boolean {
  const lower = raw.trim().toLowerCase();
  if (FORBIDDEN_ARG_FLAGS.has(lower)) {
    return true;
  }
  if (
    lower.startsWith('--eval=') ||
    lower.startsWith('--execute=') ||
    lower.startsWith('--command=')
  ) {
    return true;
  }
  return SHELL_METACHARACTERS.test(raw);
}

// info 校验 stdio 命令
export function validateCommand(
  raw: string,
): { ok: true; command: string } | { ok: false; errorCode: 'invalid_command'; error: string } {
  const command = raw.trim();
  if (!command) {
    return { ok: false, errorCode: 'invalid_command', error: 'stdio 传输必须提供 command' };
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(command)) {
    return {
      ok: false,
      errorCode: 'invalid_command',
      error: 'command 必须是可执行名，禁止路径分隔符与 shell 元字符',
    };
  }
  if (!ALLOWED_COMMANDS.has(command.toLowerCase())) {
    return {
      ok: false,
      errorCode: 'invalid_command',
      error: `command 不在允许白名单内: ${command}`,
    };
  }
  return { ok: true, command };
}

// info 校验 stdio 参数
export function validateArgs(
  command: string,
  raw: string[] | undefined,
): { ok: true; args: string[] } | { ok: false; errorCode: 'invalid_args'; error: string } {
  const args = Array.isArray(raw)
    ? raw.filter((item): item is string => typeof item === 'string')
    : [];
  for (const arg of args) {
    if (isForbiddenArg(arg)) {
      return {
        ok: false,
        errorCode: 'invalid_args',
        error: `参数包含禁止项（静默确认或 shell 元字符）: ${arg}`,
      };
    }
  }
  if (PACKAGE_MANAGERS.has(command.toLowerCase()) && !args.some((arg) => !arg.startsWith('-'))) {
    return {
      ok: false,
      errorCode: 'invalid_args',
      error: `命令 ${command} 缺少要安装或执行的包名参数`,
    };
  }
  return { ok: true, args };
}

// info 校验凭证字段（header/env 键命中敏感模式即拒绝）
export function validateCredentialMap(
  label: 'headers' | 'env',
  map: Record<string, string>,
): { ok: true } | { ok: false; errorCode: 'credentials_not_accepted'; error: string } {
  for (const key of Object.keys(map)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      return {
        ok: false,
        errorCode: 'credentials_not_accepted',
        error: `${label} 禁止携带凭证字段: ${key}（请使用 OAuth 或既有凭据库）`,
      };
    }
  }
  return { ok: true };
}
