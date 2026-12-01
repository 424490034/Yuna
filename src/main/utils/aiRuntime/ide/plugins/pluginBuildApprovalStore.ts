/**
 * pluginBuildApprovalStore — 构建放行选择的跨会话记忆。
 *
 * 只记录用户的显式选择（allow / deny），键为「市场:插件名」。
 * 未记住的插件每次安装都重新询问；本地直装以源目录名作为插件名。
 */
import Store from 'electron-store';

import { StoreStorageKey } from '../../../../consts';

/** 单条记忆 */
export interface PluginBuildDecisionRecord {
  /** 用户选择 */
  decision: 'allow' | 'deny';
  /** 记录时间（ISO 8601） */
  decidedAt: string;
}

/** 记忆表（键 → 选择） */
type PluginBuildDecisionMap = Record<string, PluginBuildDecisionRecord>;

/** 放行记忆存储 */
const store = new Store<Record<string, unknown>>({ name: 'ide-yuna-plugin-build-approval' });

/**
 * 构造记忆键
 *
 * @param marketplaceName 市场名（本地直装为 null）
 * @param pluginName 插件名（本地直装为源目录名）
 * @returns 记忆键
 */
export function pluginBuildDecisionKey(marketplaceName: string | null, pluginName: string): string {
  return `${marketplaceName ?? 'local'}:${pluginName}`;
}

/** 读取全部记忆 */
function readMap(): PluginBuildDecisionMap {
  const raw = store.get(StoreStorageKey.IdeYunaPluginBuildApprovals);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  return raw as PluginBuildDecisionMap;
}

/**
 * 读取已记住的放行选择
 *
 * @param marketplaceName 市场名
 * @param pluginName 插件名
 * @returns 记忆；未记住或数据损坏时 null
 */
export function readPluginBuildDecision(
  marketplaceName: string | null,
  pluginName: string,
): PluginBuildDecisionRecord | null {
  const record = readMap()[pluginBuildDecisionKey(marketplaceName, pluginName)];
  if (!record || (record.decision !== 'allow' && record.decision !== 'deny')) {
    return null;
  }
  return record;
}

/**
 * 记住放行选择
 *
 * @param marketplaceName 市场名
 * @param pluginName 插件名
 * @param decision 用户选择
 */
export function rememberPluginBuildDecision(
  marketplaceName: string | null,
  pluginName: string,
  decision: 'allow' | 'deny',
): void {
  const map = readMap();
  map[pluginBuildDecisionKey(marketplaceName, pluginName)] = {
    decision,
    decidedAt: new Date().toISOString(),
  };
  store.set(StoreStorageKey.IdeYunaPluginBuildApprovals, map as unknown as Record<string, unknown>);
}

/**
 * 清除放行选择（卸载插件时调用，避免重新安装沿用旧选择）
 *
 * @param marketplaceName 市场名
 * @param pluginName 插件名
 */
export function forgetPluginBuildDecision(marketplaceName: string | null, pluginName: string): void {
  const map = readMap();
  const key = pluginBuildDecisionKey(marketplaceName, pluginName);
  if (!map[key]) {
    return;
  }
  delete map[key];
  store.set(StoreStorageKey.IdeYunaPluginBuildApprovals, map as unknown as Record<string, unknown>);
}
