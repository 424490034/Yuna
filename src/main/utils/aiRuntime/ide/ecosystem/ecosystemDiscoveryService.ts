/**
 * 生态发现服务：汇总内置、插件、用户与项目来源，产出可展示的发现清单。
 *
 * 口径：
 * - 技能/命令/代理来自真实磁盘扫描，插件贡献来自插件运行态聚合；
 * - 同名按「项目 > 用户 > 插件 > 内置」去重，被覆盖项通过 `duplicates` 暴露；
 * - 结果按工作区缓存，面板刷新或文件变更时显式失效。
 */

import { YUNA_BUILTIN_SLASH_COMMANDS } from '../../../../../shared/ai/agentSlashCommands';
import type { CapabilitySourceOverrides } from '../../../../../shared/ide/capabilitySources';
import type { SkillProviderOverrides } from '../../../../../shared/ide/skillProviders';
import { getPluginRuntimeState } from '../plugins/pluginRuntimeService';
import { getSystemPresetSkills } from '../../skills/systemSkillSources';
import {
  buildDiscoveryCacheKey,
  isDiscoveryItemDisabled,
  isDiscoverySourceDisabled,
} from './ecosystemProviderFilterCore';
import {
  dedupeEcosystemItems,
  scanEcosystem,
  type EcosystemItem,
  type EcosystemScanResult,
  type EcosystemScanSource,
} from './ecosystemScanCore';
import {
  isEquivalentDiscoveredItem,
  type DedupeOptions,
} from '../plugins/ecosystemDiscoveryCore';
import {
  buildEcosystemSummary,
  type EcosystemDiscoverySummary,
} from './ecosystemSummaryCore';
import { createEcosystemScanSources } from './ecosystemScanSources';

/** 发现缓存时长（毫秒） */
export const ECOSYSTEM_DISCOVERY_TTL_MS = 15_000;

/** 发现快照 */
export interface EcosystemDiscoverySnapshot {
  /** 工作区根 */
  workspaceRoot: string | null;
  /** 扫描时间戳 */
  scannedAt: number;
  /** 去重后条目 */
  items: EcosystemItem[];
  /** 停用来源条目（不占同名键，供排查） */
  disabled: EcosystemItem[];
  /** 预过滤条目（能力源整体关闭，不占同名键） */
  filtered: EcosystemItem[];
  /** 被抑制条目（隐藏技能，占同名键但不注入） */
  suppressed: EcosystemItem[];
  /** 等效遮挡条目（同一文件跨来源别名） */
  equivalentShadowed: EcosystemItem[];
  /** 覆盖记录 */
  duplicates: EcosystemScanResult['duplicates'];
  /** 来源统计 */
  summary: EcosystemDiscoverySummary;
  /** 扫描错误 */
  errors: string[];
}

/** 发现入参 */
export interface DiscoverEcosystemOptions {
  /** 强制刷新 */
  force?: boolean;
  /** 来源覆盖（测试用） */
  sourcesOverride?: EcosystemScanSource[];
  /** 技能 provider 启停覆盖（缺省全部启用） */
  providerOverrides?: SkillProviderOverrides;
  /** 能力源启停覆盖（缺省全部启用） */
  capabilityOverrides?: CapabilitySourceOverrides;
  /** 去重前完全剔除判定（不占用同名键） */
  filterItem?: (item: EcosystemItem) => boolean;
  /** 剔除但占用同名键判定（不存活、不做等价遮蔽） */
  suppressItem?: (item: EcosystemItem) => boolean;
  /** 跨键等价判定（不同名称视为同一资源） */
  equivalentItem?: (left: EcosystemItem, right: EcosystemItem) => boolean;
}

/** 模块级缓存 */
let cache: { key: string; at: number; snapshot: EcosystemDiscoverySnapshot } | null = null;

// info 扫描来源目录拆分到独立文件，服务层与测试共用同一入口
export { createEcosystemScanSources };

/**
 * 构造内置条目（平台命令 + 系统预设技能）
 *
 * @returns 内置条目
 */
function createBuiltinItems(): EcosystemItem[] {
  const commands: EcosystemItem[] = YUNA_BUILTIN_SLASH_COMMANDS.map((command) => ({
    kind: 'command',
    name: command.name,
    source: 'builtin',
    path: `/${command.name}`,
    description: command.description,
  }));
  const skills: EcosystemItem[] = getSystemPresetSkills().map((skill) => ({
    kind: 'skill',
    name: skill.name,
    source: 'builtin',
    provider: 'builtin',
    path: skill.directory,
    description: skill.description,
    ...(skill.version ? { version: skill.version } : {}),
  }));
  return [...commands, ...skills];
}

/**
 * 构造插件贡献条目
 *
 * @param workspaceRoot 工作区根
 * @returns 插件条目与错误
 */
async function createPluginItems(
  workspaceRoot: string | null,
): Promise<{ items: EcosystemItem[]; errors: string[] }> {
  try {
    const runtime = await getPluginRuntimeState(workspaceRoot);
    const items: EcosystemItem[] = [];
    for (const plugin of runtime.plugins) {
      items.push({
        kind: 'plugin',
        name: plugin.pluginName,
        source: 'plugin',
        path: plugin.installDir,
      });
    }
    for (const skill of runtime.skills) {
      items.push({
        kind: 'skill',
        name: skill.name,
        source: 'plugin',
        provider: 'plugin',
        path: skill.skillBaseDirAbs ?? skill.pluginRootAbs ?? skill.id,
        description: skill.description,
        ...(skill.pluginSourceName ? { version: skill.pluginSourceName } : {}),
      });
    }
    for (const command of runtime.commands) {
      items.push({
        kind: 'command',
        name: command.name,
        source: 'plugin',
        path: command.pluginRootAbs ?? command.id,
        ...(command.description ? { description: command.description } : {}),
      });
    }
    return { items, errors: [] };
  } catch (error) {
    return {
      items: [],
      errors: [`插件运行态读取失败：${error instanceof Error ? error.message : String(error)}`],
    };
  }
}

/**
 * 发现生态条目
 *
 * @param workspaceRoot 工作区根
 * @param options 强制刷新、来源覆盖与启停覆盖（测试/面板用）
 * @returns 发现快照
 */
export async function discoverEcosystem(
  workspaceRoot: string | null,
  options?: DiscoverEcosystemOptions,
): Promise<EcosystemDiscoverySnapshot> {
  const providerOverrides = options?.providerOverrides;
  const capabilityOverrides = options?.capabilityOverrides;
  const key = buildDiscoveryCacheKey(workspaceRoot, providerOverrides, capabilityOverrides);
  if (!options?.force && cache && cache.key === key && Date.now() - cache.at < ECOSYSTEM_DISCOVERY_TTL_MS) {
    return cache.snapshot;
  }
  const isItemDisabled = (item: EcosystemItem): boolean =>
    isDiscoveryItemDisabled(item, providerOverrides, capabilityOverrides);
  const dedupeOptions: DedupeOptions = {
    isItemDisabled,
    // info 技能停用走 isItemDisabled 保留登记；命令/代理/插件的能力源关闭直接剔除
    filter: (item) =>
      (item.kind !== 'skill' &&
        isDiscoverySourceDisabled(item as EcosystemItem, capabilityOverrides)) ||
      options?.filterItem?.(item) === true,
    // info 隐藏技能与显式 suppressItem 都占同名键但不注入
    suppress: (item) =>
      (item.kind === 'skill' && item.hide === true) ||
      options?.suppressItem?.(item) === true,
    equivalent: options?.equivalentItem ?? isEquivalentDiscoveredItem,
  };
  const scanned = scanEcosystem(
    options?.sourcesOverride ?? createEcosystemScanSources(workspaceRoot),
    dedupeOptions,
  );
  const plugin = await createPluginItems(workspaceRoot);
  // info 回收扫描阶段被来源优先级遮挡或被 suppress 占键的候选，统一按 provider 口径重算冲突
  const scannedCandidates = [
    ...scanned.items,
    ...scanned.duplicates.flatMap((duplicate) => duplicate.dropped),
    ...scanned.disabled,
    ...scanned.suppressed,
    ...(scanned.filtered ?? []),
  ];
  const merged = dedupeEcosystemItems(
    [...scannedCandidates, ...plugin.items, ...createBuiltinItems()],
    dedupeOptions,
  );
  const snapshot: EcosystemDiscoverySnapshot = {
    workspaceRoot,
    scannedAt: Date.now(),
    items: merged.items,
    disabled: merged.disabled,
    filtered: merged.filtered ?? [],
    suppressed: merged.suppressed,
    equivalentShadowed: merged.equivalentShadowed ?? [],
    duplicates: merged.duplicates,
    summary: buildEcosystemSummary(merged.items),
    errors: [...scanned.errors, ...plugin.errors],
  };
  cache = { key, at: snapshot.scannedAt, snapshot };
  return snapshot;
}

/** 失效发现缓存 */
export function invalidateEcosystemDiscoveryCache(): void {
  cache = null;
}
