/**
 * 斜杠命令子命令补全解析
 *
 * 口径：
 * - 仅当光标位于 `/命令 子命令` 的命令名之后、且命令声明了子命令时触发；
 * - 命令名按菜单同口径小写归一，兼容中文输入法全角斜杠；
 * - 替换范围只覆盖子命令 token，命令名与前置正文保持不动。
 */

import type { YunaBuiltinSlashCommandSubcommand } from '../../../../../../../shared/ai/agentSlashCommands';
import type { SlashMenuEntry } from './composerSlashCommands';

/** 子命令补全上下文 */
export interface SubcommandCompletionContext {
  /** 命令规范名（小写，不含斜杠） */
  commandName: string;
  /** 已输入的子命令前缀 */
  query: string;
  /** 整段命令 token 起始偏移（含前导斜杠） */
  start: number;
  /** 子命令 token 起始偏移 */
  tokenStart: number;
  /** 子命令 token 结束偏移（含光标后余部） */
  tokenEnd: number;
}

/** 命令 token + 空白 + 子命令 token（锚定光标前末尾） */
const SUBCOMMAND_AT_CARET_RE =
  /(?:^|[\s"'`(<[{，。；：！？、])([/／][^\s/／]+)([ \t]+)([^\s]*)$/u;

/** 去掉前导斜杠并小写归一 */
function normalizeCommandName(raw: string): string {
  return raw.replace(/^[/／]+/u, '').toLowerCase();
}

/**
 * 解析光标处的子命令补全上下文。
 * @param fullText 富文本纯文本
 * @param caret 光标偏移
 * @param entries 已合并菜单项
 * @returns 子命令补全上下文；不满足条件时 null
 */
export function resolveSubcommandCompletion(
  fullText: string,
  caret: number,
  entries: readonly SlashMenuEntry[]
): SubcommandCompletionContext | null {
  if (caret <= 0 || caret > fullText.length) {
    return null;
  }
  const before = fullText.slice(0, caret);
  const match = SUBCOMMAND_AT_CARET_RE.exec(before);
  if (!match) {
    return null;
  }
  const commandToken = match[1] ?? '';
  const whitespace = match[2] ?? '';
  const query = match[3] ?? '';
  const commandName = normalizeCommandName(commandToken);
  if (!commandName) {
    return null;
  }
  const entry = entries.find((item) => item.name === commandName);
  if (!entry?.subcommands?.length) {
    return null;
  }
  // info 裸命令可直接提交时，空前缀不自动弹出子命令补全
  if (entry.subcommandOptional === true && query.trim().length === 0) {
    return null;
  }
  const start = match.index + match[0].indexOf(commandToken);
  const tokenStart = start + commandToken.length + whitespace.length;
  const rest = /^[^\s]*/u.exec(fullText.slice(caret))?.[0] ?? '';
  return {
    commandName,
    query,
    start,
    tokenStart,
    tokenEnd: caret + rest.length,
  };
}

/**
 * 由命令名与子命令名组装 Enter 直执用的完整命令行。
 * @param commandName 命令规范名（不含斜杠）
 * @param subName 子命令名
 * @returns 完整命令行（如 `/loop stop`）
 */
export function buildSubcommandCommandLine(commandName: string, subName: string): string {
  return `/${commandName} ${subName}`.trim();
}

/**
 * 按前缀过滤子命令（名称前缀不区分大小写）。
 * @param entry 菜单项
 * @param query 已输入前缀
 * @returns 命中的子命令清单
 */
export function filterSubcommandEntries(
  entry: SlashMenuEntry,
  query: string
): readonly YunaBuiltinSlashCommandSubcommand[] {
  const subcommands = entry.subcommands ?? [];
  const q = query.trim().toLowerCase();
  if (!q) {
    return subcommands;
  }
  return subcommands.filter((item) => item.name.toLowerCase().startsWith(q));
}
