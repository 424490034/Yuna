/**
 * 内置斜杠命令注册与解析
 *
 * 口径：
 * - 内置命令统一注册到命令注册表（来源 builtin），别名映射到同一规范名；
 * - 解析只取首个词元，参数原样返回，由调用方按命令校验元数；
 * - 未注册、缺前导 `/`、空输入均返回 null。
 */

import {
  createSlashCommandRegistry,
  normalizeCommandName,
} from './slashCommandRegistryCore';

/** 内置命令规范名 */
export type BuiltinSlashCommandName =
  | 'compact'
  | 'context'
  | 'export'
  | 'share'
  | 'speak'
  | 'transcribe';

/** 内置命令定义 */
interface BuiltinCommandDefinition {
  /** 规范名 */
  name: BuiltinSlashCommandName;
  /** 别名（含中文命令名） */
  aliases?: readonly string[];
  /** 说明 */
  description: string;
}

/** 内置命令清单 */
const BUILTIN_COMMANDS: readonly BuiltinCommandDefinition[] = [
  { name: 'compact', description: '压缩当前对话上下文' },
  { name: 'context', aliases: ['上下文'], description: '查看上下文来源占用' },
  { name: 'export', aliases: ['导出'], description: '导出当前会话（md/json/docx/xlsx/pptx）' },
  { name: 'share', aliases: ['分享'], description: '生成脱敏会话片段并复制路径' },
  { name: 'speak', aliases: ['朗读'], description: '朗读最近一条助手回复' },
  { name: 'transcribe', aliases: ['转写'], description: '转写工作区内音频文件为文本' },
];

/** 命令注册表 */
const registry = createSlashCommandRegistry();

/** 别名 → 规范名 */
const canonicalNameByAlias = new Map<string, BuiltinSlashCommandName>();

for (const command of BUILTIN_COMMANDS) {
  const names = [command.name, ...(command.aliases ?? [])];
  for (const name of names) {
    registry.register({ name, source: 'builtin', description: command.description });
    canonicalNameByAlias.set(normalizeCommandName(name), command.name);
  }
}

/** 解析结论 */
export interface ResolvedBuiltinCommand {
  /** 规范名 */
  name: BuiltinSlashCommandName;
  /** 参数列表 */
  args: string[];
}

/**
 * 解析内置命令
 *
 * @param text 用户输入
 * @returns 解析结论；非内置命令返回 null
 */
export function resolveBuiltinSlashCommand(text: string): ResolvedBuiltinCommand | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith('/')) {
    return null;
  }
  const tokens = trimmed.slice(1).split(/\s+/).filter((token) => token.length > 0);
  const head = tokens[0];
  if (!head) {
    return null;
  }
  const normalized = normalizeCommandName(head);
  if (!registry.resolve(normalized)) {
    return null;
  }
  const canonical = canonicalNameByAlias.get(normalized);
  if (!canonical) {
    return null;
  }
  return { name: canonical, args: tokens.slice(1) };
}

/** 列出内置命令（按规范名升序） */
export function listBuiltinSlashCommands(): Array<{
  name: BuiltinSlashCommandName;
  description: string;
}> {
  return [...BUILTIN_COMMANDS]
    .map((command) => ({ name: command.name, description: command.description }))
    .sort((left, right) => left.name.localeCompare(right.name));
}
