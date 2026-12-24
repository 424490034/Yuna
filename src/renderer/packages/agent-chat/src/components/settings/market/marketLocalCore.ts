/**
 * marketLocalCore — 本地规则/命令市场条目派生（纯函数）
 *
 * 兼容现有扁平存储：规则来自 `.yuna/rules` 扫描结果，命令来自 `.yuna/commands`；
 * 不参与远程源搜索，仅做本地筛选。
 */

import type {
  AgentCommand,
  AgentItemOrigin,
  AgentRule,
} from '../../../types/agentSettingsTypes';

/** 本地条目类型 */
export type LocalMarketItemType = 'rule' | 'command';

/** 本地市场条目 */
export interface LocalMarketItem {
  /** 唯一 id */
  id: string;
  /** 名称 */
  name: string;
  /** 描述 */
  description: string;
  /** 类型 */
  type: LocalMarketItemType;
  /** 归属 */
  origin?: AgentItemOrigin;
}

/** 本地筛选值 */
export type LocalMarketFilter = 'all' | LocalMarketItemType;

/** 规则转本地条目 */
function ruleToItem(rule: AgentRule): LocalMarketItem {
  return {
    id: `rule:${rule.id}`,
    name: rule.name || rule.id,
    description: rule.content.replace(/\s+/g, ' ').trim().slice(0, 160),
    type: 'rule',
    ...(rule.origin ? { origin: rule.origin } : {}),
  };
}

/** 命令转本地条目 */
function commandToItem(command: AgentCommand): LocalMarketItem {
  const description =
    command.description?.trim() ||
    command.body.replace(/\s+/g, ' ').trim().slice(0, 160);
  return {
    id: `command:${command.id}`,
    name: command.name || `/${command.slash}`,
    description,
    type: 'command',
    ...(command.origin ? { origin: command.origin } : {}),
  };
}

/** 合并规则与命令为本地条目 */
export function buildLocalItems(
  rules: readonly AgentRule[],
  commands: readonly AgentCommand[],
): LocalMarketItem[] {
  return [...rules.map((rule) => ruleToItem(rule)), ...commands.map((command) => commandToItem(command))];
}

/** 按类型与关键词筛选本地条目 */
export function filterLocalItems(
  items: readonly LocalMarketItem[],
  filter: LocalMarketFilter,
  keyword: string,
): LocalMarketItem[] {
  const kw = keyword.trim().toLowerCase();
  return items.filter((item) => {
    if (filter !== 'all' && item.type !== filter) {
      return false;
    }
    if (!kw) {
      return true;
    }
    return (
      item.name.toLowerCase().includes(kw) ||
      item.description.toLowerCase().includes(kw)
    );
  });
}
