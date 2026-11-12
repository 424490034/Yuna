/**
 * 工具权限规则归一：按行为、工具名与规则内容去重，保留首条。
 */

import type { AgentToolPermissionRule } from '../types/agentSettingsTypes';

/** 生成规则唯一键（工具名忽略大小写，内容去首尾空白） */
function buildRuleKey(rule: AgentToolPermissionRule): string {
  const toolName = rule.toolName.trim().toLowerCase();
  const ruleContent = (rule.ruleContent ?? '').trim();
  return `${rule.behavior}\u0000${toolName}\u0000${ruleContent}`;
}

/**
 * 去重工具权限规则
 * @param rules 原始规则列表
 * @returns 去重后的规则列表（保持首次出现顺序）
 */
export function dedupeToolPermissionRules(
  rules: readonly AgentToolPermissionRule[],
): AgentToolPermissionRule[] {
  const seen = new Set<string>();
  const result: AgentToolPermissionRule[] = [];
  for (const rule of rules) {
    const key = buildRuleKey(rule);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(rule);
  }
  return result;
}
