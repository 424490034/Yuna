/**
 * SCM 视图偏好（视图模式 / 排序键 / 仓库可见性）：
 * 模块级外部 store（editor 左栏与 agent 右栏多实例共享同一状态），
 * 经 localStore 持久化（IDE 重启后保留）。
 */
import { useMemo, useSyncExternalStore } from 'react';
import { readLocal, writeLocal } from '../utils/localStore';

/** 变更列表视图模式（tree = 文件夹树；list = 平铺列表，VS Code scm.viewMode 语义） */
export type ScmViewMode = 'tree' | 'list';

/** 列表模式排序键（VS Code scm.defaultViewSortKey 语义） */
export type ScmViewSortKey = 'path' | 'name' | 'status';

/** 视图偏好状态形状 */
export interface ScmViewPrefsState {
	/** 变更面板视图模式 */
	viewMode: ScmViewMode;
	/** 列表模式排序键（仅列表模式生效，树模式固定目录优先 + 名称） */
	sortKey: ScmViewSortKey;
	/** 提交内容视图模式（历史/画布展开区；VS Code scm.graphView.viewMode 语义） */
	historyViewMode: ScmViewMode;
	/** 是否恒显行内操作（VS Code scm.alwaysShowActions 语义） */
	alwaysShowActions: boolean;
	/** 是否自动定位活动文件所在变更行（VS Code scm.autoReveal 语义） */
	autoReveal: boolean;
	/** 隐藏的仓库 rootKey 列表（'main' = 主项目；至少保留一个仓库可见） */
	hiddenRepos: string[];
}

/** localStore 持久化键 */
const STORAGE_KEY = 'yuna.scm.viewPrefs';

/** 默认偏好：树视图 + 按路径排序 + 提交内容树视图 + 行内操作悬停显示 + 自动定位开启 + 全部仓库可见 */
const DEFAULT_STATE: ScmViewPrefsState = { viewMode: 'tree', sortKey: 'path', historyViewMode: 'tree', alwaysShowActions: false, autoReveal: true, hiddenRepos: [] };

/** 读取持久化偏好（字段级容错，非法值回落默认） */
function loadState(): ScmViewPrefsState {
	const saved = readLocal<Partial<ScmViewPrefsState>>(STORAGE_KEY);
	if (!saved) {
		return DEFAULT_STATE;
	}
	return {
		viewMode: saved.viewMode === 'list' ? 'list' : 'tree',
		sortKey: saved.sortKey === 'name' || saved.sortKey === 'status' ? saved.sortKey : 'path',
		historyViewMode: saved.historyViewMode === 'list' ? 'list' : 'tree',
		alwaysShowActions: saved.alwaysShowActions === true,
		autoReveal: saved.autoReveal !== false,
		hiddenRepos: Array.isArray(saved.hiddenRepos)
			? saved.hiddenRepos.filter((k): k is string => typeof k === 'string')
			: [],
	};
}

// 模块级共享状态（多实例订阅同一引用，更新时整体替换触发重渲）
let state: ScmViewPrefsState = loadState();
const listeners = new Set<() => void>();

/** 更新偏好并持久化（引用替换 + 全量写回） */
function updateState(patch: Partial<ScmViewPrefsState>): void {
	state = { ...state, ...patch };
	writeLocal(STORAGE_KEY, state);
	for (const listener of listeners) {
		listener();
	}
}

/** 外部 store 订阅（useSyncExternalStore 协议） */
function subscribe(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/** SCM 视图偏好 hook：返回快照状态与稳定动作集 */
export function useScmViewPrefs(): ScmViewPrefsState & {
	setViewMode: (viewMode: ScmViewMode) => void;
	setSortKey: (sortKey: ScmViewSortKey) => void;
	setHistoryViewMode: (viewMode: ScmViewMode) => void;
	setAlwaysShowActions: (alwaysShowActions: boolean) => void;
	setAutoReveal: (autoReveal: boolean) => void;
	toggleRepoVisibility: (rootKey: string) => void;
} {
	const snapshot = useSyncExternalStore(subscribe, () => state);
	return useMemo(
		() => ({
			...snapshot,
			// 设置变更面板视图模式（树/列表）
			setViewMode: (viewMode: ScmViewMode) => updateState({ viewMode }),
			// 设置列表排序键
			setSortKey: (sortKey: ScmViewSortKey) => updateState({ sortKey }),
			// 设置提交内容视图模式（树/列表）
			setHistoryViewMode: (viewMode: ScmViewMode) => updateState({ historyViewMode: viewMode }),
			// 设置行内操作是否恒显
			setAlwaysShowActions: (alwaysShowActions: boolean) => updateState({ alwaysShowActions }),
			// 设置自动定位活动文件
			setAutoReveal: (autoReveal: boolean) => updateState({ autoReveal }),
			// 切换仓库可见性（'main' 或参考根 rootKey）
			toggleRepoVisibility: (rootKey: string) =>
				updateState({
					hiddenRepos: state.hiddenRepos.includes(rootKey)
						? state.hiddenRepos.filter((k) => k !== rootKey)
						: [...state.hiddenRepos, rootKey],
				}),
		}),
		[snapshot],
	);
}
