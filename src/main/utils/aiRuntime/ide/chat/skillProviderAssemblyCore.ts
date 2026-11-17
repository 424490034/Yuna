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
import {
  isSkillProviderEnabled,
  isSkillProviderId,
  resolveSkillProviderPriority,
  type SkillProviderOverrides,
} from '../../../../../shared/ide/skillProviders';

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
  providerOverrides?: SkillProviderOverrides;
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

/** 收集未登记 provider 标识（去重保序） */
function collectUnknownProviders(
  skills: readonly ProviderScopedSkill[],
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const skill of skills) {
    const provider = skill.provider?.trim();
    if (!provider || isSkillProviderId(provider) || seen.has(provider)) {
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
    const enabled = isSkillProviderEnabled({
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
      resolveSkillProviderPriority(left.skill.provider) -
      resolveSkillProviderPriority(right.skill.provider);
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
