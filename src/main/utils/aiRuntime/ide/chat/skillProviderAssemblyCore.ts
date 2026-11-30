/**
 * skillProviderAssemblyCore — 技能按 provider 装配（过滤 + 冲突去重 + 可观测）。
 *
 * 规则：
 * - 停用 provider（provider 覆盖或所属能力源关闭）的条目一律不参与注入；
 * - 停用条目不得占用同名键，避免遮挡低优先级但已启用的来源；
 * - 启用条目按 provider 优先级稳定排序，同优先级保持输入顺序，首条获胜；
 * - 未登记 provider fail-open，按兜底优先级参与并在结果中登记，便于排查。
 */

import type { CapabilitySourceOverrides } from '../../../../../shared/ide/capabilitySources';
import { isCapabilitySourceEnabled, type CapabilitySourceId } from '../../../../../shared/ide/capabilitySources';
import {
  isSkillProviderId,
  resolveSkillProviderPriority as resolveRegisteredSkillProviderPriority,
  SKILL_PROVIDER_CAPABILITY_SOURCE,
} from '../../../../../shared/ide/skillProviders';

/**
 * 扩展 provider 优先级（数值越小越优先）：
 * 覆盖共享契约未登记但技能发现层会产出的来源名，
 * 避免其被当作未知来源统一排到最末。
 */
const EXTENDED_SKILL_PROVIDER_PRIORITY: Readonly<Record<string, number>> = Object.freeze({
  native: 0,
  custom: -1,
  skillshare: 5,
  codex: 25,
  agents: 25,
  'claude-plugins': 25,
  github: 45,
});

/** 扩展 provider 归属能力源（整源启停口径） */
const EXTENDED_SKILL_PROVIDER_CAPABILITY: Readonly<Record<string, CapabilitySourceId>> = Object.freeze({
  native: 'workspace',
  custom: 'user',
  skillshare: 'plugin',
  codex: 'legacy',
  agents: 'legacy',
  'claude-plugins': 'plugin',
  github: 'workspace',
});

/** provider 启停覆盖输入（在共享契约基础上容纳扩展 provider 名） */
export type SkillProviderOverrideInput = Readonly<Record<string, boolean | undefined>>;

/** 带 provider 标识的技能最小面 */
export interface ProviderScopedSkill {
  /** 技能 slug（同名冲突键） */
  slug: string;
  /** 来源 provider（未登记值按兜底处理） */
  provider?: string;
}

/** 装配入参 */
export interface SkillProviderAssemblyInput<T extends ProviderScopedSkill> {
  /** 候选技能（输入顺序作为同优先级决胜） */
  skills: readonly T[];
  /** provider 级启停覆盖 */
  providerOverrides?: SkillProviderOverrideInput;
  /** 能力源级启停覆盖 */
  capabilityOverrides?: CapabilitySourceOverrides;
}

/** 装配结论 */
export interface SkillProviderAssemblyResult<T extends ProviderScopedSkill> {
  /** 生效技能（已过滤并按优先级排序） */
  skills: T[];
  /** 因来源停用被丢弃的条目 */
  disabled: T[];
  /** 同名冲突中被更高优先级遮挡的条目 */
  shadowed: Array<{ skill: T; winner: T }>;
  /** 出现过的未登记 provider 标识 */
  unknownProviders: string[];
}

/** 同名键归一（大小写与首尾空白不敏感） */
function buildSkillKey(slug: string, index: number): string {
  const normalized = slug.trim().toLowerCase();
  return normalized || `__anon__:${index}`;
}

/** 判定 provider 是否已覆盖（共享契约或扩展表） */
function isKnownProvider(provider: string | undefined): boolean {
  if (!provider) return false;
  return isSkillProviderId(provider) || EXTENDED_SKILL_PROVIDER_PRIORITY[provider] !== undefined;
}

/** 解析 provider 冲突优先级（扩展表 → 共享契约 → 未登记兜底） */
function resolveProviderPriority(provider?: string): number {
  if (!provider) return 90;
  if (EXTENDED_SKILL_PROVIDER_PRIORITY[provider] !== undefined) {
    return EXTENDED_SKILL_PROVIDER_PRIORITY[provider];
  }
  return isSkillProviderId(provider) ? resolveRegisteredSkillProviderPriority(provider) : 90;
}

/** 解析 provider 归属能力源（未登记返回 undefined） */
function resolveProviderCapability(provider: string): CapabilitySourceId | undefined {
  if (isSkillProviderId(provider)) return SKILL_PROVIDER_CAPABILITY_SOURCE[provider];
  return EXTENDED_SKILL_PROVIDER_CAPABILITY[provider];
}

/** 判定 provider 是否启用：显式覆盖优先，能力源整源关闭次之 */
function isProviderEnabled(input: {
  provider?: string;
  overrides?: SkillProviderOverrideInput;
  capabilityOverrides?: CapabilitySourceOverrides;
}): boolean {
  const provider = input.provider;
  if (!provider) return true;
  if (input.overrides?.[provider] === false) return false;
  const capability = resolveProviderCapability(provider);
  if (!capability) return true;
  return isCapabilitySourceEnabled(input.capabilityOverrides, capability);
}

/** 收集未登记 provider 标识（去重保序） */
function collectUnknownProviders(
  skills: readonly ProviderScopedSkill[],
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const skill of skills) {
    const provider = skill.provider?.trim();
    if (!provider || isKnownProvider(provider) || seen.has(provider)) {
      continue;
    }
    seen.add(provider);
    out.push(provider);
  }
  return out;
}

/** 按 provider 装配技能：停用不占键，同名按优先级首胜 */
export function assembleSkillsByProvider<T extends ProviderScopedSkill>(
  input: SkillProviderAssemblyInput<T>,
): SkillProviderAssemblyResult<T> {
  const disabled: T[] = [];
  const active: Array<{ skill: T; index: number }> = [];
  input.skills.forEach((skill, index) => {
    const enabled = isProviderEnabled({
      provider: skill.provider,
      overrides: input.providerOverrides,
      capabilityOverrides: input.capabilityOverrides,
    });
    if (enabled) {
      active.push({ skill, index });
    } else {
      disabled.push(skill);
    }
  });

  active.sort((left, right) => {
    const priorityDelta =
      resolveProviderPriority(left.skill.provider) - resolveProviderPriority(right.skill.provider);
    return priorityDelta !== 0 ? priorityDelta : left.index - right.index;
  });

  const winners = new Map<string, T>();
  const shadowed: Array<{ skill: T; winner: T }> = [];
  for (const { skill, index } of active) {
    const key = buildSkillKey(skill.slug, index);
    const winner = winners.get(key);
    if (winner) {
      shadowed.push({ skill, winner });
      continue;
    }
    winners.set(key, skill);
  }

  return {
    skills: [...winners.values()],
    disabled,
    shadowed,
    unknownProviders: collectUnknownProviders(input.skills),
  };
}

/** 生成装配可观测摘要（日志与面板共用） */
export function summarizeSkillProviderAssembly<T extends ProviderScopedSkill>(
  result: SkillProviderAssemblyResult<T>,
): {
  active: number;
  disabled: number;
  shadowed: number;
  unknownProviders: string[];
} {
  return {
    active: result.skills.length,
    disabled: result.disabled.length,
    shadowed: result.shadowed.length,
    unknownProviders: [...result.unknownProviders],
  };
}
