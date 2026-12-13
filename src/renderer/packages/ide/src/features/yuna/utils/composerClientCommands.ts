/**
 * 客户端动作斜杠命令
 *
 * 口径：
 * - 这些命令在本窗口内直接触发既有界面能力，不发给模型；
 * - 名称与内置命令/用户命令冲突时由调用方跳过，不抢占既有命令；
 * - 动作只承担导航与模式切换，不引入新的后端能力。
 */
import type { SettingsNavId } from '../types/settingsNav';
import type { SlashMenuEntry } from './composerSlashCommands';

/** 客户端命令动作 */
export type ComposerClientCommandAction =
  | { kind: 'open-settings'; nav: SettingsNavId }
  | { kind: 'open-model-picker' }
  | { kind: 'open-jobs'; threadId?: string }
  | { kind: 'toggle-plan-mode' };

/** 客户端命令定义 */
export interface ComposerClientCommandDefinition {
  /** 命令名（不含前导 /） */
  name: string;
  /** 说明的 i18n key */
  descriptionKey: string;
  /** 选择后执行的动作 */
  action: ComposerClientCommandAction;
}

/** 客户端命令清单 */
export const COMPOSER_CLIENT_COMMANDS: readonly ComposerClientCommandDefinition[] = [
  {
    name: 'settings',
    descriptionKey: 'slashCmd.clientSettingsDesc',
    action: { kind: 'open-settings', nav: 'general' },
  },
  {
    name: 'mcp',
    descriptionKey: 'slashCmd.clientMcpDesc',
    action: { kind: 'open-settings', nav: 'tools' },
  },
  {
    name: 'models',
    descriptionKey: 'slashCmd.clientModelsDesc',
    action: { kind: 'open-settings', nav: 'models' },
  },
  {
    name: 'model',
    descriptionKey: 'slashCmd.clientModelDesc',
    action: { kind: 'open-model-picker' },
  },
  {
    name: 'switch',
    descriptionKey: 'slashCmd.clientSwitchDesc',
    action: { kind: 'open-model-picker' },
  },
  {
    name: 'usage',
    descriptionKey: 'slashCmd.clientUsageDesc',
    action: { kind: 'open-settings', nav: 'models' },
  },
  {
    name: 'skills',
    descriptionKey: 'slashCmd.clientSkillsDesc',
    action: { kind: 'open-settings', nav: 'agents' },
  },
  {
    name: 'agents',
    descriptionKey: 'slashCmd.clientAgentsDesc',
    action: { kind: 'open-settings', nav: 'agents' },
  },
  {
    name: 'plugins',
    descriptionKey: 'slashCmd.clientPluginsDesc',
    action: { kind: 'open-settings', nav: 'ecosystem' },
  },
  {
    name: 'marketplace',
    descriptionKey: 'slashCmd.clientMarketplaceDesc',
    action: { kind: 'open-settings', nav: 'marketplace' },
  },
  {
    name: 'tools',
    descriptionKey: 'slashCmd.clientToolsDesc',
    action: { kind: 'open-settings', nav: 'tools' },
  },
  {
    name: 'knowledge',
    descriptionKey: 'slashCmd.clientKnowledgeDesc',
    action: { kind: 'open-settings', nav: 'knowledge' },
  },
  {
    name: 'diagnostics',
    descriptionKey: 'slashCmd.clientDiagnosticsDesc',
    action: { kind: 'open-settings', nav: 'diagnostics' },
  },
  {
    name: 'jobs',
    descriptionKey: 'slashCmd.clientJobsDesc',
    action: { kind: 'open-jobs' },
  },
  {
    name: 'plan',
    descriptionKey: 'slashCmd.clientPlanDesc',
    action: { kind: 'toggle-plan-mode' },
  },
];

/**
 * 客户端命令转菜单项
 *
 * @param takenNames 已被占用的命令名（小写）
 * @returns 菜单条目（同名冲突项跳过）
 */
export function clientCommandsToSlashMenuEntries(
  takenNames: ReadonlySet<string>,
): SlashMenuEntry[] {
  const out: SlashMenuEntry[] = [];
  for (const command of COMPOSER_CLIENT_COMMANDS) {
    const key = command.name.toLowerCase();
    if (takenNames.has(key)) {
      continue;
    }
    out.push({
      id: `client-${key}`,
      name: key,
      descriptionKey: command.descriptionKey,
      insert: { type: 'action', action: command.action },
      source: 'builtin',
    });
  }
  return out;
}

/**
 * 解析命令名对应的客户端动作
 *
 * @param name 命令名（可带前导 /）
 * @returns 动作；非客户端命令返回 null
 */
export function resolveClientCommandAction(name: string): ComposerClientCommandAction | null {
  const key = name.trim().replace(/^\/+/, '').toLowerCase();
  return COMPOSER_CLIENT_COMMANDS.find((command) => command.name === key)?.action ?? null;
}
