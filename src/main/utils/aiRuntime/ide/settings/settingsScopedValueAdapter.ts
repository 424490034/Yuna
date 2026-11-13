// info 作用域设置值适配器：统一承接归一化、类型校验与命令值解析，作为后续合并的唯一接缝
import { execFile } from 'node:child_process';

import type { SettingHandle } from './settingsRegistryCore';

// info 命令值前缀
export const SCOPED_COMMAND_PREFIX = '!';

// info 命令执行超时（毫秒）
export const SCOPED_COMMAND_TIMEOUT_MS = 10_000;

// info 命令输出缓冲上限（字节）
const SCOPED_COMMAND_MAX_BUFFER = 64 * 1024;

// info 允许的命令名（仅密钥与密管类工具；不含 shell 与通用解释器）
const SCOPED_ALLOWED_COMMANDS: readonly string[] = [
  'op',
  'bw',
  'pass',
  'secret-tool',
  'security',
  'gpg',
  'vault',
  'aws',
  'az',
  'gcloud',
  'sops',
  'kwallet-query',
  'keychain',
];

// info 禁止的命令扩展名（脚本类需要解释器）
const SCOPED_FORBIDDEN_EXTENSIONS: readonly string[] = [
  '.bat',
  '.cmd',
  '.com',
  '.ps1',
  '.sh',
  '.js',
  '.mjs',
  '.cjs',
];

// info shell 操作符（未加引号时拒绝）
const SCOPED_SHELL_OPERATORS = ';|&<>`';

// info 归一化与校验结果
export type PreparedScopedValue =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly error: Error };

// info 命令值解析器
export type ScopedCommandResolver = (value: string) => Promise<string | undefined>;

// info 格式化错误文案
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// info 按声明类型判断值形态
function matchesType(handle: SettingHandle, value: unknown): boolean {
  switch (handle.type) {
    case 'boolean':
      return typeof value === 'boolean';
    case 'string':
      return typeof value === 'string';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'enum':
      return typeof value === 'string' && (handle.enumValues.length === 0 || handle.enumValues.includes(value));
    case 'array':
      return Array.isArray(value);
    case 'record':
      return typeof value === 'object' && value !== null && !Array.isArray(value);
    default:
      return false;
  }
}

// info 归一化 + 自定义校验 + 类型校验（任一失败返回错误）
export function prepareScopedSettingValue(handle: SettingHandle, raw: unknown): PreparedScopedValue {
  if (raw === undefined || raw === null) {
    return { ok: false, error: new Error(`设置值缺失：${handle.id}`) };
  }
  let value: unknown = raw;
  if (handle.definition.normalize) {
    try {
      value = handle.definition.normalize(raw);
    } catch (error) {
      return { ok: false, error: new Error(errorText(error)) };
    }
  }
  if (handle.definition.validate) {
    try {
      handle.definition.validate(value);
    } catch (error) {
      return { ok: false, error: new Error(errorText(error)) };
    }
  }
  if (!matchesType(handle, value)) {
    return { ok: false, error: new Error(`期望 ${handle.type} 类型`) };
  }
  return { ok: true, value };
}

// info 判断是否为命令值
export function isScopedCommandValue(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith(SCOPED_COMMAND_PREFIX);
}

// info 命令分词（支持单双引号；拒绝未闭合引号与 shell 操作符）
function tokenizeScopedCommand(text: string): string[] | undefined {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let started = false;
  for (const char of text) {
    if (quote !== null) {
      if (char === quote) {
        quote = null;
      } else {
        current += char;
      }
      started = true;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      started = true;
      continue;
    }
    if (/\s/.test(char)) {
      if (started) {
        tokens.push(current);
        current = '';
        started = false;
      }
      continue;
    }
    if (SCOPED_SHELL_OPERATORS.includes(char)) {
      return undefined;
    }
    current += char;
    started = true;
  }
  if (quote !== null) {
    return undefined;
  }
  if (started) {
    tokens.push(current);
  }
  return tokens.length > 0 ? tokens : undefined;
}

// info 归一化命令名（小写并去掉 .exe）
function normalizeCommandName(raw: string): string {
  const lower = raw.toLowerCase();
  return lower.endsWith('.exe') ? lower.slice(0, -4) : lower;
}

// info 校验命令名（拒绝路径、脚本扩展名与白名单外命令）
function assertAllowedCommand(raw: string): string | undefined {
  const command = normalizeCommandName(raw);
  if (command.length === 0) {
    return undefined;
  }
  if (raw.includes('/') || raw.includes('\\')) {
    return undefined;
  }
  if (SCOPED_FORBIDDEN_EXTENSIONS.some((extension) => command.endsWith(extension))) {
    return undefined;
  }
  return SCOPED_ALLOWED_COMMANDS.includes(command) ? command : undefined;
}

// info 执行命令值（不经过 shell，标准输出去首尾空白；失败返回 undefined）
export async function resolveScopedCommandValue(value: string): Promise<string | undefined> {
  const text = value.slice(SCOPED_COMMAND_PREFIX.length).trim();
  if (text.length === 0 || /[\r\n\0]/.test(text)) {
    return undefined;
  }
  const tokens = tokenizeScopedCommand(text);
  if (!tokens) {
    return undefined;
  }
  const [rawCommand, ...args] = tokens;
  const command = rawCommand ? assertAllowedCommand(rawCommand) : undefined;
  if (!command) {
    return undefined;
  }
  return await new Promise<string | undefined>((resolve) => {
    execFile(
      command,
      args,
      {
        timeout: SCOPED_COMMAND_TIMEOUT_MS,
        windowsHide: true,
        maxBuffer: SCOPED_COMMAND_MAX_BUFFER,
        encoding: 'utf8',
      },
      (error, stdout) => {
        if (error) {
          resolve(undefined);
          return;
        }
        const trimmed = String(stdout ?? '').trim();
        resolve(trimmed.length > 0 ? trimmed : undefined);
      },
    );
  });
}


