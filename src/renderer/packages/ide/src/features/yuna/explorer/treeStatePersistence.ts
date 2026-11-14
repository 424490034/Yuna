/**
 * treeStatePersistence — 资源管理器树展开/折叠状态的跨会话持久化入口：
 * 按工作区隔离存储，读写前统一过滤与容量截断；载荷编解码与活动时间维护见 treeStatePayload。
 * 工作区标识显式传入时直接使用；缺省时按路径形态的根键推导，无法推导则不持久化。
 */

import { readTreeStateByStorageKey, writeTreeStateByStorageKey } from './treeStatePayload';

/** 持久化键前缀（完整键 = 前缀 + 规范化工作区标识） */
export const TREE_STATE_LS_KEY_PREFIX = 'yuna.explorer.treeState.';

export { TREE_STATE_VERSION, TREE_STATE_VERSION_PREVIOUS } from './treeStatePayload';
export type { PersistedTreeState } from './treeStatePayload';
export { MAX_TREE_STATE_KEYS, isPersistedExpandedKey, normalizeExpandedKeys, truncateExpandedKeys } from './treeStateKeys';
export { parsePersistedTreeState, serializeTreeState } from './treeStatePayload';

/** 规范化工作区标识（反斜杠转正斜杠、去尾分隔、转小写；空值返回空串） */
export function normalizeTreeWorkspaceKey(key: string | null | undefined): string {
	return (key ?? '').trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

/** 根键是否为路径形态（含目录分隔符或盘符；常量根键如 main 不满足） */
function isPathLikeRootKey(key: string): boolean {
	return key.includes('/') || /^[a-z]:/.test(key);
}

/** 派生工作区持久化标识：显式键优先；否则用路径形态的根键拼接；均无返回空串（不持久化） */
export function deriveTreeWorkspaceKey(
	persistKey: string | null | undefined,
	roots: readonly { rootKey: string }[],
): string {
	const explicit = normalizeTreeWorkspaceKey(persistKey);
	if (explicit) {
		return explicit;
	}
	// 主根键固定为常量（不随工作区变化），仅路径形态的参考根键能区分工作区
	const pathKeys = roots
		.map((r) => normalizeTreeWorkspaceKey(r.rootKey))
		.filter((k) => k.length > 0 && isPathLikeRootKey(k));
	return pathKeys.length > 0 ? pathKeys.join('|') : '';
}

/** 计算工作区对应的持久化键（空标识返回空串） */
export function treeStateStorageKey(workspaceKey: string): string {
	const normalized = normalizeTreeWorkspaceKey(workspaceKey);
	return normalized ? `${TREE_STATE_LS_KEY_PREFIX}${normalized}` : '';
}

/** 读取工作区展开键集合（无数据/损坏返回空集合；版本失效则清理后返回空集合） */
export function readPersistedTreeState(workspaceKey: string): ReadonlySet<string> {
	return readTreeStateByStorageKey(treeStateStorageKey(workspaceKey));
}

/** 写入工作区展开键集合（空标识跳过；序列化失败静默忽略） */
export function writePersistedTreeState(workspaceKey: string, expanded: Iterable<string>, now?: number): void {
	writeTreeStateByStorageKey(treeStateStorageKey(workspaceKey), expanded, now);
}
