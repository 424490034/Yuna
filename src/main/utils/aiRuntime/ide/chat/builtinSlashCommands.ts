/**
 * 内置斜杠命令注册与解析
 *
 * 口径：
 * - 内置命令统一注册到命令注册表（来源 builtin），别名映射到同一规范名；
 * - 命令名后按空白或冒号分隔参数，参数按空白切分返回；
 * - 声明 allowArgs:false 的命令带参时返回拒绝信息，由调用方回执用法；
 * - 未注册、缺前导 `/`、空输入均返回 null。
 */

import {
  createSlashCommandRegistry,
  normalizeCommandName,
} from './slashCommandRegistryCore';
import { parseSlashInvocation, validateCommandArgs } from './commandArgPolicyCore';
import {
  YUNA_BUILTIN_SLASH_COMMANDS,
  type YunaBuiltinSlashCommandName,
  type YunaBuiltinSlashCommandSubcommand,
} from '../../../../../shared/ai/agentSlashCommands';

/** 内置命令规范名 */
export type BuiltinSlashCommandName = YunaBuiltinSlashCommandName | 'loop' | 'cleanse';

/** 命令注册表 */
const registry = createSlashCommandRegistry();

/** 别名 → 规范名 */
const canonicalNameByAlias = new Map<string, BuiltinSlashCommandName>();

for (const command of YUNA_BUILTIN_SLASH_COMMANDS) {
  const names = [command.name, ...(command.aliases ?? [])];
  for (const name of names) {
    registry.register({
      name,
      source: 'builtin',
      description: command.description,
      ...(command.inlineHint ? { inlineHint: command.inlineHint } : {}),
      ...(command.subcommands ? { subcommands: command.subcommands } : {}),
      ...(command.allowArgs !== undefined ? { allowArgs: command.allowArgs } : {}),
      ...(command.subcommandOptional !== undefined
        ? { subcommandOptional: command.subcommandOptional }
        : {}),
    });
    canonicalNameByAlias.set(normalizeCommandName(name), command.name);
  }
}

/** 解析结论 */
export interface ResolvedBuiltinCommand {
  /** 规范名 */
  name: BuiltinSlashCommandName;
  /** 参数列表 */
  args: string[];
  /** 参数策略拒绝信息（通过时缺省） */
  rejection?: {
    /** 拒绝原因码 */
    code: string;
    /** 面向用户的说明 */
    message: string;
  };
}

/**
 * 解析内置命令
 *
 * 支持空白与冒号两种分隔（`/cmd arg` 与 `/cmd:arg`）；
 * 声明 allowArgs:false 的命令带参时返回拒绝信息，由调用方回执用法。
 *
 * @param text 用户输入
 * @returns 解析结论；非内置命令返回 null
 */
export function resolveBuiltinSlashCommand(text: string): ResolvedBuiltinCommand | null {
  const trimmed = text.trim();
  const invocation = parseSlashInvocation(trimmed);
  if (!invocation) {
    return null;
  }
  const normalized = normalizeCommandName(invocation.name);
  const definition = registry.resolve(normalized);
  if (!definition) {
    return null;
  }
  const canonical = canonicalNameByAlias.get(normalized);
  if (!canonical) {
    return null;
  }
  const args = invocation.args.split(/\s+/).filter((token) => token.length > 0);
  const validation = validateCommandArgs({
    allowArgs: definition.allowArgs,
    args: invocation.args,
  });
  if (!validation.ok) {
    return {
      name: canonical,
      args,
      rejection: {
        code: validation.reason ?? 'args-not-allowed',
        message: validation.message ?? '该命令不接受参数，请检查用法。',
      },
    };
  }
  return { name: canonical, args };
}

/** 列出内置命令（按规范名升序；含参数提示与子命令元数据） */
export function listBuiltinSlashCommands(): Array<{
  name: BuiltinSlashCommandName;
  description: string;
  inlineHint?: string;
  subcommands?: readonly YunaBuiltinSlashCommandSubcommand[];
}> {
  return [...YUNA_BUILTIN_SLASH_COMMANDS]
    .map((command) => ({
      name: command.name,
      description: command.description,
      ...(command.inlineHint ? { inlineHint: command.inlineHint } : {}),
      ...(command.subcommands ? { subcommands: command.subcommands } : {}),
    }))
    .sort((left, right) => left.name.localeCompare(right.name));
}
