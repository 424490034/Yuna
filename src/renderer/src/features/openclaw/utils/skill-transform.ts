/**
 * 技能数据转换工具
 * 将 Gateway RPC、ClawHub 列表、技能配置三源数据合并为统一的 Skill 列表
 */
import type { Skill } from '../types/skill';

/* Gateway 技能状态 */
type GatewaySkillStatus = {
  skillKey: string;
  slug?: string;
  name?: string;
  description?: string;
  disabled?: boolean;
  emoji?: string;
  version?: string;
  author?: string;
  config?: Record<string, unknown>;
  bundled?: boolean;
  always?: boolean;
  source?: string;
  baseDir?: string;
  filePath?: string;
};

/* ClawHub 列表结果项 */
type ClawHubListResult = {
  slug: string;
  version?: string;
  source?: string;
  baseDir?: string;
};

/* 技能配置映射 */
type SkillConfigMap = Record<string, { apiKey?: string; env?: Record<string, string> }>;

/* 合并技能数据参数 */
interface CombineSkillsDataParams {
  gatewaySkills: GatewaySkillStatus[] | undefined;
  clawhubResults: ClawHubListResult[] | undefined;
  configResult: SkillConfigMap;
  currentSkills: Skill[];
}

/* OpenClaw 内置技能白名单，与构建时 trimBundledOpenClawSkills 的清理策略保持一致 */
const BUNDLED_OPENCLAW_SKILL_ALLOWLIST = new Set(['skill-creator']);

/**
 * 判断 Gateway 返回的 bundled 技能是否允许显示
 * 只有白名单内的 bundled 技能会保留（当前仅 skill-creator）
 */
function isAllowedBundledGatewaySkill(status: GatewaySkillStatus): boolean {
  if (!status.bundled) return true;
  const aliases = [status.skillKey, status.slug].filter((s): s is string => Boolean(s));
  return aliases.some((alias) => BUNDLED_OPENCLAW_SKILL_ALLOWLIST.has(alias));
}

/* 合并三源技能数据为统一的 Skill 列表 */
export function combineSkillsData({
  gatewaySkills,
  clawhubResults,
  configResult,
  currentSkills,
}: CombineSkillsDataParams): Skill[] {
  let combinedSkills: Skill[] = [];

  if (gatewaySkills) {
    combinedSkills = gatewaySkills
      .filter((s) => isAllowedBundledGatewaySkill(s))
      .map((s) => {
      const directConfig = configResult[s.skillKey] || {};
      return {
        id: s.skillKey,
        slug: s.slug || s.skillKey,
        name: s.name || s.skillKey,
        description: s.description || '',
        enabled: !s.disabled,
        icon: s.emoji || '📦',
        version: s.version || '1.0.0',
        author: s.author,
        config: {
          ...(s.config || {}),
          ...directConfig,
        },
        isCore: s.bundled && s.always,
        isBundled: s.bundled,
        source: s.source,
        baseDir: s.baseDir,
        filePath: s.filePath,
      };
    });
  } else if (currentSkills.length > 0) {
    combinedSkills = [...currentSkills];
  }

  if (clawhubResults) {
    clawhubResults.forEach((cs) => {
      const existing = combinedSkills.find((s) => s.id === cs.slug);
      if (existing) {
        if (!existing.baseDir && cs.baseDir) {
          existing.baseDir = cs.baseDir;
        }
        if (!existing.source && cs.source) {
          existing.source = cs.source;
        }
        return;
      }
      const directConfig = configResult[cs.slug] || {};
      combinedSkills.push({
        id: cs.slug,
        slug: cs.slug,
        name: cs.slug,
        description: 'Recently installed, initializing...',
        enabled: false,
        icon: '⌛',
        version: cs.version || 'unknown',
        author: undefined,
        config: directConfig,
        isCore: false,
        isBundled: false,
        source: cs.source || 'openclaw-managed',
        baseDir: cs.baseDir,
      });
    });
  }

  return combinedSkills;
}

export type { GatewaySkillStatus, ClawHubListResult, SkillConfigMap };
