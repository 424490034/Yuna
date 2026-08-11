/**
 * Skill Type Definitions
 * Types for skills/plugins
 */

/**
 * Skill 市场元数据
 */
export interface SkillMarketplaceMeta {
  provider: string;
  slug?: string;
  installedVersion?: string;
  manifestPath?: string;
  originPath?: string;
}

/**
 * Skill data structure
 */
export interface Skill {
  id: string;
  slug?: string;
  name: string;
  description: string;
  enabled: boolean;
  icon?: string;
  version?: string;
  author?: string;
  configurable?: boolean;
  config?: Record<string, unknown>;
  isCore?: boolean;
  isBundled?: boolean;
  dependencies?: string[];
  source?: string;
  baseDir?: string;
  filePath?: string;
  marketplace?: SkillMarketplaceMeta;
}

/**
 * Quick-access skill (shown in the chat composer skill picker).
 * Mirrors ClawX v0.5.3 `shared/types/skill.ts`.
 */
export interface QuickAccessSkill {
  name: string;
  description: string;
  source: 'workspace' | 'openclaw' | 'agents' | 'legacy';
  sourceLabel: string;
  manifestPath: string;
  baseDir: string;
}

/**
 * Skill bundle (preset skill collection)
 */
export interface SkillBundle {
  id: string;
  name: string;
  nameZh: string;
  description: string;
  descriptionZh: string;
  icon: string;
  skills: string[];
  recommended?: boolean;
}


/**
 * Marketplace skill data
 */
export interface MarketplaceSkill {
  slug: string;
  name: string;
  description: string;
  version: string;
  author?: string;
  downloads?: number;
  stars?: number;
}

/**
 * Skill configuration schema
 */
export interface SkillConfigSchema {
  type: 'object';
  properties: Record<string, {
    type: 'string' | 'number' | 'boolean' | 'array';
    title?: string;
    description?: string;
    default?: unknown;
    enum?: unknown[];
  }>;
  required?: string[];
}
