/**
 * 生态发现 provider 过滤内核：停用来源判定与缓存键组装。
 */
import path from 'node:path';
import {
  isCapabilitySourceEnabled,
  type CapabilitySourceId,
  type CapabilitySourceOverrides,
} from '../../../../../shared/ide/capabilitySources';
import {
  buildCapabilitySourceOverrideSignature,
  buildSkillProviderOverrideSignature,
  isSkillProviderEnabled,
  type SkillProviderOverrides,
} from '../../../../../shared/ide/skillProviders';
import type { EcosystemItem } from './ecosystemScanCore';

/** 映射发现来源到能力源标识 */
function resolveCapabilitySource(source: EcosystemItem['source']): CapabilitySourceId {
  if (source === 'project') {
    return 'workspace';
  }
  if (source === 'builtin') {
    return 'legacy';
  }
  return source;
}

/** 判定发现条目所属能力源是否被整体关闭（filter 态：不占同名键） */
export function isDiscoverySourceDisabled(
  item: EcosystemItem,
  capabilityOverrides: CapabilitySourceOverrides | undefined,
): boolean {
  return !isCapabilitySourceEnabled(capabilityOverrides, resolveCapabilitySource(item.source));
}

/** 判定发现条目是否来自已停用 provider（非技能条目视为启用） */
export function isDiscoveryItemDisabled(
  item: EcosystemItem,
  providerOverrides: SkillProviderOverrides | undefined,
  capabilityOverrides: CapabilitySourceOverrides | undefined,
): boolean {
  if (item.kind !== 'skill') {
    return false;
  }
  return !isSkillProviderEnabled({
    provider: item.provider,
    overrides: providerOverrides,
    capabilityOverrides,
  });
}

/** 组装含启停覆盖的缓存键（覆盖变化立即失效） */
export function buildDiscoveryCacheKey(
  workspaceRoot: string | null,
  providerOverrides: SkillProviderOverrides | undefined,
  capabilityOverrides: CapabilitySourceOverrides | undefined,
): string {
  const rootKey = workspaceRoot?.trim()
    ? path.resolve(workspaceRoot).replace(/\\/g, '/').toLowerCase()
    : '(none)';
  const providerKey = buildSkillProviderOverrideSignature(providerOverrides);
  const capabilityKey = buildCapabilitySourceOverrideSignature(capabilityOverrides);
  return `${rootKey}\u0000${providerKey}\u0000${capabilityKey}`;
}
