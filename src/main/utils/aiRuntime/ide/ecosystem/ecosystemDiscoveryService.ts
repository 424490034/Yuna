/**
 * 生态发现服务：汇总内置、插件、用户与项目来源，产出可展示的发现清单。
 *
 * 口径：
 * - 技能/命令/代理来自真实磁盘扫描，插件贡献来自插件运行态聚合；
 * - 同名按「项目 > 用户 > 插件 > 内置」去重，被覆盖项通过 `duplicates` 暴露；
 * - 结果按工作区缓存，面板刷新或文件变更时显式失效。
 */

import os from 'node:os';
import path from 'node:path';
import { YUNA_BUILTIN_SLASH_COMMANDS } from '../../../../../shared/ai/agentSlashCommands';
import { getPluginRuntimeState } from '../plugins/pluginRuntimeService';
import { getSystemPresetSkills } from '../../skills/systemSkillSources';
import {
  dedupeEcosystemItems,
  scanEcosystem,
  type EcosystemItem,
  type EcosystemScanResult,
  type EcosystemScanSource,
} from './ecosystemScanCore';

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
  /** 覆盖记录 */
  duplicates: EcosystemScanResult['duplicates'];
  /** 来源统计 */
  summary: {
    /** 条目总数 */
    total: number;
    /** 按类型计数 */
    byKind: Record<string, number>;
    /** 按来源计数 */
    bySource: Record<string, number>;
  };
  /** 扫描错误 */
  errors: string[];
}

/** 模块级缓存 */
let cache: { key: string; at: number; snapshot: EcosystemDiscoverySnapshot } | null = null;

/**
 * 构造磁盘扫描来源
 *
 * @param workspaceRoot 工作区根（null 时仅用户级）
 * @returns 来源目录集合
 */
export function createEcosystemScanSources(workspaceRoot: string | null): EcosystemScanSource[] {
  const home = os.homedir();
  const sources: EcosystemScanSource[] = [
    {
      source: 'user',
      skillsRoot: path.join(home, '.yuna', 'skills'),
      commandsRoot: path.join(home, '.yuna', 'commands'),
    },
    // info 兼容其他生态：用户级 .claude 技能/命令/代理
    {
      source: 'user',
      skillsRoot: path.join(home, '.claude', 'skills'),
      commandsRoot: path.join(home, '.claude', 'commands'),
      agentsRoot: path.join(home, '.claude', 'agents'),
    },
  ];
  if (workspaceRoot?.trim()) {
    const root = path.resolve(workspaceRoot);
    sources.push({
      source: 'project',
      skillsRoot: path.join(root, '.yuna', 'skills'),
      commandsRoot: path.join(root, '.yuna', 'commands'),
      agentsRoot: path.join(root, '.yuna', 'agents'),
    });
    // info 兼容其他生态：项目级 .claude 技能/命令/代理
    sources.push({
      source: 'project',
      skillsRoot: path.join(root, '.claude', 'skills'),
      commandsRoot: path.join(root, '.claude', 'commands'),
      agentsRoot: path.join(root, '.claude', 'agents'),
    });
  }
  return sources;
}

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
 * 统计快照摘要
 *
 * @param items 去重后的条目
 * @returns 来源与类型计数
 */
function buildSummary(items: readonly EcosystemItem[]): EcosystemDiscoverySnapshot['summary'] {
  const byKind: Record<string, number> = {};
  const bySource: Record<string, number> = {};
  for (const item of items) {
    byKind[item.kind] = (byKind[item.kind] ?? 0) + 1;
    bySource[item.source] = (bySource[item.source] ?? 0) + 1;
  }
  return { total: items.length, byKind, bySource };
}

/**
 * 发现生态条目
 *
 * @param workspaceRoot 工作区根
 * @param options 强制刷新与来源覆盖（测试用）
 * @returns 发现快照
 */
export async function discoverEcosystem(
  workspaceRoot: string | null,
  options?: { force?: boolean; sourcesOverride?: EcosystemScanSource[] },
): Promise<EcosystemDiscoverySnapshot> {
  const key = workspaceRoot?.trim() ? path.resolve(workspaceRoot).replace(/\\/g, '/').toLowerCase() : '(none)';
  if (!options?.force && cache && cache.key === key && Date.now() - cache.at < ECOSYSTEM_DISCOVERY_TTL_MS) {
    return cache.snapshot;
  }
  const scanned = scanEcosystem(options?.sourcesOverride ?? createEcosystemScanSources(workspaceRoot));
  const plugin = await createPluginItems(workspaceRoot);
  const merged = dedupeEcosystemItems([...scanned.items, ...plugin.items, ...createBuiltinItems()]);
  const snapshot: EcosystemDiscoverySnapshot = {
    workspaceRoot,
    scannedAt: Date.now(),
    items: merged.items,
    duplicates: merged.duplicates,
    summary: buildSummary(merged.items),
    errors: [...scanned.errors, ...plugin.errors],
  };
  cache = { key, at: snapshot.scannedAt, snapshot };
  return snapshot;
}

/** 失效发现缓存 */
export function invalidateEcosystemDiscoveryCache(): void {
  cache = null;
}
