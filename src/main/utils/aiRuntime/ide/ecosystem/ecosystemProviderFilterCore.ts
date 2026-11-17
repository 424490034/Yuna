/**
 * 生态发现 provider 过滤内核：停用来源判定与缓存键组装。
 */
import path from 'node:path';
import type { CapabilitySourceOverrides } from '../../../../../shared/ide/capabilitySources';
import {
  buildCapabilitySourceOverrideSignature,
  buildSkillProviderOverrideSignature,
  isSkillProviderEnabled,
  type SkillProviderOverrides,
} from '../../../../../shared/ide/skillProviders';
import type { EcosystemItem } from './ecosystemScanCore';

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
