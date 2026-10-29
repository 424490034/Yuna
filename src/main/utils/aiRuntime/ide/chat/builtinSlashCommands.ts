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
import {
  YUNA_BUILTIN_SLASH_COMMANDS,
  type YunaBuiltinSlashCommandName,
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
    registry.register({ name, source: 'builtin', description: command.description });
    canonicalNameByAlias.set(normalizeCommandName(name), command.name);
  }
}

// info /loop 为主进程本地命令：仅注册主进程解析表，渲染层菜单由后续批次接线
registry.register({ name: 'loop', source: 'builtin', description: '按固定提示词循环执行（/loop stop 停止）' });
canonicalNameByAlias.set('loop', 'loop');

// info /cleanse 为主进程本地命令：触发工作区清理修复循环（发现→修复→验证→报告），仅注册主进程解析表
registry.register({ name: 'cleanse', source: 'builtin', description: '对当前工作区执行清理修复循环（发现诊断→子代理修复→验证→报告）' });
canonicalNameByAlias.set('cleanse', 'cleanse');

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
  return [...YUNA_BUILTIN_SLASH_COMMANDS]
    .map((command) => ({ name: command.name, description: command.description }))
    .sort((left, right) => left.name.localeCompare(right.name));
}
