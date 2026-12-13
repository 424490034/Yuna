/**
 * 外部会话工具翻译公共构件
 *
 * 口径：
 * - 只提供参数读取、命令归一与本地工具调用构造的纯函数；
 * - 本地工具入参命名与本地原生工具一致（read/write/edit/grep/glob/todo/bash）。
 */

import { isForeignRecord } from './foreignSessionRecordCore';

/** 翻译后的本地工具调用 */
export interface NativeToolCall {
  /** 本地工具名 */
  name: string;
  /** 本地工具入参 */
  input: Record<string, unknown>;
}

/** 单次调用的翻译结果记录 */
export interface CallRecord {
  /** 本地工具名 */
  name: string;
  /** 是否为 shell 类调用（结果需剥离包络） */
  shell: boolean;
}

/** 读取普通对象入参 */
export function asArgs(value: unknown): Record<string, unknown> | undefined {
  return isForeignRecord(value) ? value : undefined;
}

/** 读取非空字符串字段 */
export function str(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/** 读取正整数字段 */
export function positiveInt(record: Record<string, unknown>, key: string): number | undefined {
  const value = record[key];
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined;
}

/** 构造 read 目标：文件路径附带行区间选择器 */
export function readTarget(file: string, start?: number, end?: number): string {
  if (end !== undefined) {
    return `${file}:${start ?? 1}-${end}`;
  }
  return start === undefined || start === 1 ? file : `${file}:${start}-`;
}

/** 脚本执行外壳名 */
const SCRIPT_SHELLS: Readonly<Record<string, true>> = {
  bash: true,
  zsh: true,
  sh: true,
  dash: true,
  ksh: true,
  fish: true,
};

/** 无需引号的 POSIX 参数 */
const PLAIN_ARGUMENT = /^[\w@%+=:,./-]+$/;

/** 把字符串或 argv 统一为一条 shell 命令 */
export function shellCommand(command: unknown): string | undefined {
  if (typeof command === 'string') {
    return command.trim() ? command : undefined;
  }
  if (!Array.isArray(command) || command.length === 0) {
    return undefined;
  }
  const argv: string[] = [];
  for (const item of command) {
    if (typeof item !== 'string') {
      return undefined;
    }
    argv.push(item);
  }
  const [program, flag, script] = argv;
  if (argv.length === 3 && SCRIPT_SHELLS[program] && (flag === '-c' || flag === '-lc')) {
    return script || undefined;
  }
  return argv.map((arg) => (PLAIN_ARGUMENT.test(arg) ? arg : `'${arg.replace(/'/g, `'\\''`)}'`)).join(' ');
}

/** bash 调用 */
export function bashCall(command: string, cwd?: string): NativeToolCall {
  return { name: 'bash', input: { command, ...(cwd ? { cwd } : {}) } };
}

/** read 调用 */
export function readCall(target: string): NativeToolCall {
  return { name: 'read', input: { path: target } };
}

/** 一组替换 */
export interface Replacement {
  /** 旧文本 */
  old_string: string;
  /** 新文本 */
  new_string: string;
}

/** 生成单次替换 */
export function replacement(args: Record<string, unknown>, oldKey: string, newKey: string): Replacement | undefined {
  const oldText = args[oldKey];
  const newText = args[newKey];
  if (typeof oldText !== 'string' || typeof newText !== 'string') {
    return undefined;
  }
  return { old_string: oldText, new_string: newText };
}

/** edit 调用 */
export function editCall(file: string, replacements: readonly Replacement[]): NativeToolCall | undefined {
  if (replacements.length === 0) {
    return undefined;
  }
  return {
    name: 'edit',
    input: replacements.length === 1 ? { path: file, ...replacements[0] } : { path: file, edits: replacements },
  };
}

/** 收集多替换列表 */
export function replacements(value: unknown, oldKey: string, newKey: string): Replacement[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const out: Replacement[] = [];
  for (const item of value) {
    const args = asArgs(item);
    const edit = args ? replacement(args, oldKey, newKey) : undefined;
    if (!edit) {
      return [];
    }
    out.push(edit);
  }
  return out;
}

/** 目录与文件名 glob 合并为一条检索路径 */
export function scopedPath(dir: string | undefined, glob: string | undefined): string | undefined {
  if (!glob) {
    return dir;
  }
  if (!dir || glob.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(glob)) {
    return glob;
  }
  const base = dir.replace(/\/+$/, '');
  return glob.includes('/') ? `${base}/${glob}` : `${base}/**/${glob}`;
}

/** grep 调用 */
export function grepCall(
  pattern: string | undefined,
  target: string | undefined,
  ignoreCase: boolean,
): NativeToolCall | undefined {
  if (!pattern) {
    return undefined;
  }
  return {
    name: 'grep',
    input: { pattern, ...(target ? { path: target } : {}), ...(ignoreCase ? { case: false } : {}) },
  };
}

/** glob 调用 */
export function globCall(dir: string | undefined, pattern: string | undefined): NativeToolCall | undefined {
  if (!pattern) {
    return undefined;
  }
  const target = !dir || pattern.startsWith('/') ? pattern : `${dir.replace(/\/+$/, '')}/${pattern}`;
  return { name: 'glob', input: { path: target } };
}

/** 收集非空字符串数组 */
export function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item !== '') : [];
}

/** 计划状态映射到本地 todo 状态 */
function todoStatus(value: unknown): 'pending' | 'in_progress' | 'completed' {
  if (value === 'in_progress') {
    return 'in_progress';
  }
  if (value === 'completed' || value === 'done') {
    return 'completed';
  }
  return 'pending';
}

/** 把外来计划翻译为本地 todo 全量列表 */
export function todoCall(items: unknown, textKey: string, statusKey: string): NativeToolCall | undefined {
  if (!Array.isArray(items)) {
    return undefined;
  }
  const todos: Array<{ content: string; status: string }> = [];
  for (const item of items) {
    const args = asArgs(item);
    const content = args ? str(args, textKey) : undefined;
    if (!args || !content) {
      return undefined;
    }
    todos.push({ content, status: todoStatus(args[statusKey]) });
  }
  return { name: 'todo', input: { op: 'replace', todos } };
}

/** 判断字符串是否为本地 MCP 工具命名 mcp__<server>__<tool> */
export function isMcpName(name: string): boolean {
  return /^mcp__[^_].+__.+$/.test(name);
}
