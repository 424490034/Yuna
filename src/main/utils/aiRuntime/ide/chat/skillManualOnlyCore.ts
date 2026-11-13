/**
 * skillManualOnlyCore — 仅手动触发技能的设置层 glob 归一与过滤。
 *
 * 命中 slug 或展示名的技能标记 hide：不进模型技能索引，
 * 仍可经 `./slug` 显式调用与 `skill://` 寻址读取。
 */

import type { AgentPrepSkill } from './agentMessagePrepCore';
import { globMatch } from './permissionGlobMatch';

/** 归一化设置层手动技能 glob 名单（仅保留非空字符串） */
export function normalizeManualSkillPatterns(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean);
}

/** 判断技能是否命中手动触发 glob（slug 与展示名均可匹配，忽略大小写） */
export function isManualOnlySkill(
  skill: Pick<AgentPrepSkill, 'slug' | 'name'>,
  patterns: readonly string[],
): boolean {
  if (patterns.length === 0) {
    return false;
  }
  const names: string[] = [skill.slug];
  const displayName = skill.name?.trim();
  if (displayName) {
    names.push(displayName);
  }
  return patterns.some((pattern) => names.some((name) => globMatch(pattern, name)));
}

/**
 * 应用手动技能 glob：命中项标记 hide（已隐藏项原样保留）。
 * 无模式时返回原数组，避免无谓拷贝。
 */
export function applyManualSkillPatterns(
  skills: AgentPrepSkill[],
  patterns: readonly string[],
): AgentPrepSkill[] {
  if (patterns.length === 0) {
    return skills;
  }
  return skills.map((skill) =>
    skill.hide === true || !isManualOnlySkill(skill, patterns) ? skill : { ...skill, hide: true },
  );
}
