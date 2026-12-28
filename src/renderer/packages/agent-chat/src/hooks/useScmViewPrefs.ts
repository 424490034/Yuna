/**
 * SCM 视图偏好（视图模式 / 排序键 / 仓库可见性 / 提交输入 / 执行确认）：
 * 模块级外部 store（editor 左栏与 agent 右栏多实例共享同一状态），
 * 经 localStore 持久化（IDE 重启后保留）。
 */
import { useMemo, useSyncExternalStore } from 'react';
import { readLocal, writeLocal } from '../utils/localStore';

/** 变更列表视图模式（tree = 文件夹树；list = 平铺列表） */
export type ScmViewMode = 'tree' | 'list';

/** 列表模式排序键 */
export type ScmViewSortKey = 'path' | 'name' | 'status';

/** 未跟踪文件展示方式 */
export type ScmUntrackedChangesPref = 'mixed' | 'separate' | 'hidden';

/** 提交后自动执行的动作 */
export type ScmPostCommitCommand = 'none' | 'push' | 'sync';

/** 视图偏好状态形状 */
export interface ScmViewPrefsState {
	/** 变更面板视图模式 */
	viewMode: ScmViewMode;
	/** 列表模式排序键（仅列表模式生效，树模式固定目录优先 + 名称） */
	sortKey: ScmViewSortKey;
	/** 提交内容视图模式（历史/画布展开区） */
	historyViewMode: ScmViewMode;
	/** 是否恒显行内操作 */
	alwaysShowActions: boolean;
	/** 是否自动定位活动文件所在变更行 */
	autoReveal: boolean;
	/** 未跟踪文件展示方式（mixed = 并入更改；separate = 独立分组；hidden = 不展示） */
	untrackedChanges: ScmUntrackedChangesPref;
	/** 暂存分组为空时是否仍显示 */
	alwaysShowStagedChangesGroup: boolean;
	/** 单击变更行是否直接打开差异 */
	openDiffOnClick: boolean;
	/** 分组标题是否展示操作按钮 */
	showActionButton: boolean;
	/** 提交输入区是否展示操作按钮 */
	showInputActionButton: boolean;
	/** 提交输入框最小行数（1..50） */
	inputMinLineCount: number;
	/** 提交输入框最大行数（1..50） */
	inputMaxLineCount: number;
	/** 提交输入框字号 */
	inputFontSize: number;
	/** 文件树是否折叠单子目录 */
	compactFolders: boolean;
	/** 是否恒显仓库分组 */
	alwaysShowRepositories: boolean;
	/** 是否启用智能提交（无暂存时自动暂存全部并提交） */
	enableSmartCommit: boolean;
	/** 无暂存变更时是否提示智能提交 */
	suggestSmartCommit: boolean;
	/** 提交后自动执行的动作 */
	postCommitCommand: ScmPostCommitCommand;
	/** 提交时是否追加 sign-off */
	alwaysSignOff: boolean;
	/** 提交时是否允许跳过钩子校验 */
	allowNoVerifyCommit: boolean;
	/** 丢弃更改前是否二次确认 */
	confirmDiscard: boolean;
	/** 创建空提交前是否二次确认 */
	confirmEmptyCommits: boolean;
	/** 隐藏的仓库 rootKey 列表（'main' = 主项目；至少保留一个仓库可见） */
	hiddenRepos: string[];
	/** 画布引用过滤（分支/远端/标签名；空串 = 当前 HEAD 全量历史） */
	graphRefFilter: string;
	/** 画布是否展示「待拉取」分组 */
	graphShowIncoming: boolean;
	/** 画布是否展示「待推送」分组 */
	graphShowOutgoing: boolean;
}

/** localStore 持久化键 */
const STORAGE_KEY = 'yuna.scm.viewPrefs';

/** 提交输入行数下限 */
const INPUT_LINE_MIN = 1;

/** 提交输入行数上限 */
const INPUT_LINE_MAX = 50;

/** 提交输入字号下限 */
const INPUT_FONT_SIZE_MIN = 8;

/** 提交输入字号上限 */
const INPUT_FONT_SIZE_MAX = 32;

/** 默认偏好：树视图 + 按路径排序 + 未跟踪并入更改 + 提交输入默认字号 */
const DEFAULT_STATE: ScmViewPrefsState = {
	viewMode: 'tree',
	sortKey: 'path',
	historyViewMode: 'tree',
	alwaysShowActions: false,
	autoReveal: true,
	untrackedChanges: 'mixed',
	alwaysShowStagedChangesGroup: false,
	openDiffOnClick: true,
	showActionButton: true,
	showInputActionButton: true,
	inputMinLineCount: 1,
	inputMaxLineCount: 10,
	inputFontSize: 13,
	compactFolders: true,
	alwaysShowRepositories: false,
	enableSmartCommit: false,
	suggestSmartCommit: true,
	postCommitCommand: 'none',
	alwaysSignOff: false,
	allowNoVerifyCommit: false,
	confirmDiscard: true,
	confirmEmptyCommits: true,
	hiddenRepos: [],
	graphRefFilter: '',
	graphShowIncoming: true,
	graphShowOutgoing: true,
};

/** 数值归一化：非法回落默认值，合法值四舍五入并夹取到区间 */
function clampInt(value: unknown, fallback: number, min: number, max: number): number {
	if (typeof value !== 'number' || !Number.isFinite(value)) {
		return fallback;
	}
	return Math.min(max, Math.max(min, Math.round(value)));
}

/** 归一化持久化偏好（字段级容错，非法值回落默认） */
export function normalizeScmViewPrefs(
	saved?: Partial<ScmViewPrefsState> | null,
): ScmViewPrefsState {
	if (!saved) {
		return { ...DEFAULT_STATE, hiddenRepos: [] };
	}
	return {
		viewMode: saved.viewMode === 'list' ? 'list' : 'tree',
		sortKey: saved.sortKey === 'name' || saved.sortKey === 'status' ? saved.sortKey : 'path',
		historyViewMode: saved.historyViewMode === 'list' ? 'list' : 'tree',
		alwaysShowActions: saved.alwaysShowActions === true,
		autoReveal: saved.autoReveal !== false,
		untrackedChanges:
			saved.untrackedChanges === 'separate' || saved.untrackedChanges === 'hidden'
				? saved.untrackedChanges
				: 'mixed',
		alwaysShowStagedChangesGroup: saved.alwaysShowStagedChangesGroup === true,
		openDiffOnClick: saved.openDiffOnClick !== false,
		showActionButton: saved.showActionButton !== false,
		showInputActionButton: saved.showInputActionButton !== false,
		inputMinLineCount: clampInt(saved.inputMinLineCount, 1, INPUT_LINE_MIN, INPUT_LINE_MAX),
		inputMaxLineCount: clampInt(saved.inputMaxLineCount, 10, INPUT_LINE_MIN, INPUT_LINE_MAX),
		inputFontSize: clampInt(saved.inputFontSize, 13, INPUT_FONT_SIZE_MIN, INPUT_FONT_SIZE_MAX),
		compactFolders: saved.compactFolders !== false,
		alwaysShowRepositories: saved.alwaysShowRepositories === true,
		enableSmartCommit: saved.enableSmartCommit === true,
		suggestSmartCommit: saved.suggestSmartCommit !== false,
		postCommitCommand:
			saved.postCommitCommand === 'push' || saved.postCommitCommand === 'sync'
				? saved.postCommitCommand
				: 'none',
		alwaysSignOff: saved.alwaysSignOff === true,
		allowNoVerifyCommit: saved.allowNoVerifyCommit === true,
		confirmDiscard: saved.confirmDiscard !== false,
		confirmEmptyCommits: saved.confirmEmptyCommits !== false,
		hiddenRepos: Array.isArray(saved.hiddenRepos)
			? saved.hiddenRepos.filter((k): k is string => typeof k === 'string')
			: [],
		graphRefFilter: typeof saved.graphRefFilter === 'string' ? saved.graphRefFilter : '',
		graphShowIncoming: saved.graphShowIncoming !== false,
		graphShowOutgoing: saved.graphShowOutgoing !== false,
	};
}

/** 读取持久化偏好 */
function loadState(): ScmViewPrefsState {
	return normalizeScmViewPrefs(readLocal<Partial<ScmViewPrefsState>>(STORAGE_KEY));
}

// 模块级共享状态（多实例订阅同一引用，更新时整体替换触发重渲）
let state: ScmViewPrefsState = loadState();
const listeners = new Set<() => void>();

/** 从本地缓存重读偏好并在内容变化时通知所有订阅者（跨窗口/水合广播） */
function syncStateFromLocal(): void {
	const next = loadState();
	if (JSON.stringify(next) === JSON.stringify(state)) {
		return;
	}
	state = next;
	for (const listener of listeners) {
		listener();
	}
}

// info 偏好缓存可能先于异步水合落成默认值：监听存储广播与自定义 STORAGE 事件，
// info 跨窗口修改或启动水合完成后立即重读并通知 SCM 组件，不要求浏览器刷新。
if (typeof window !== 'undefined') {
	window.addEventListener('storage', syncStateFromLocal);
	window.addEventListener('STORAGE', syncStateFromLocal);
}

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
	setUntrackedChanges: (mode: ScmUntrackedChangesPref) => void;
	setAlwaysShowStagedChangesGroup: (show: boolean) => void;
	setOpenDiffOnClick: (open: boolean) => void;
	setShowActionButton: (show: boolean) => void;
	setShowInputActionButton: (show: boolean) => void;
	setInputMinLineCount: (count: number) => void;
	setInputMaxLineCount: (count: number) => void;
	setInputFontSize: (size: number) => void;
	setCompactFolders: (compact: boolean) => void;
	setAlwaysShowRepositories: (show: boolean) => void;
	setEnableSmartCommit: (enable: boolean) => void;
	setSuggestSmartCommit: (suggest: boolean) => void;
	setPostCommitCommand: (command: ScmPostCommitCommand) => void;
	setAlwaysSignOff: (signOff: boolean) => void;
	setAllowNoVerifyCommit: (allow: boolean) => void;
	setConfirmDiscard: (confirm: boolean) => void;
	setConfirmEmptyCommits: (confirm: boolean) => void;
	toggleRepoVisibility: (rootKey: string) => void;
	/** 设置画布引用过滤（空串 = 当前 HEAD 全量历史） */
	setGraphRefFilter: (ref: string) => void;
	/** 设置画布是否展示「待拉取」分组 */
	setGraphShowIncoming: (show: boolean) => void;
	/** 设置画布是否展示「待推送」分组 */
	setGraphShowOutgoing: (show: boolean) => void;
	/** 恢复全部默认偏好 */
	reset: () => void;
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
			// 设置未跟踪文件展示方式
			setUntrackedChanges: (mode: ScmUntrackedChangesPref) => updateState({ untrackedChanges: mode }),
			// 设置暂存分组是否常显
			setAlwaysShowStagedChangesGroup: (show: boolean) =>
				updateState({ alwaysShowStagedChangesGroup: show }),
			// 设置单击是否直接打开差异
			setOpenDiffOnClick: (open: boolean) => updateState({ openDiffOnClick: open }),
			// 设置分组操作按钮是否展示
			setShowActionButton: (show: boolean) => updateState({ showActionButton: show }),
			// 设置提交输入区操作按钮是否展示
			setShowInputActionButton: (show: boolean) =>
				updateState({ showInputActionButton: show }),
			// 设置提交输入最小行数（1..50）
			setInputMinLineCount: (count: number) =>
				updateState({ inputMinLineCount: clampInt(count, state.inputMinLineCount, INPUT_LINE_MIN, INPUT_LINE_MAX) }),
			// 设置提交输入最大行数（1..50）
			setInputMaxLineCount: (count: number) =>
				updateState({ inputMaxLineCount: clampInt(count, state.inputMaxLineCount, INPUT_LINE_MIN, INPUT_LINE_MAX) }),
			// 设置提交输入字号（8..32）
			setInputFontSize: (size: number) =>
				updateState({ inputFontSize: clampInt(size, state.inputFontSize, INPUT_FONT_SIZE_MIN, INPUT_FONT_SIZE_MAX) }),
			// 设置文件树是否折叠单子目录
			setCompactFolders: (compact: boolean) => updateState({ compactFolders: compact }),
			// 设置仓库分组是否常显
			setAlwaysShowRepositories: (show: boolean) => updateState({ alwaysShowRepositories: show }),
			// 设置是否启用智能提交
			setEnableSmartCommit: (enable: boolean) => updateState({ enableSmartCommit: enable }),
			// 设置无暂存变更时是否提示智能提交
			setSuggestSmartCommit: (suggest: boolean) => updateState({ suggestSmartCommit: suggest }),
			// 设置提交后自动执行的动作
			setPostCommitCommand: (command: ScmPostCommitCommand) =>
				updateState({ postCommitCommand: command }),
			// 设置提交时是否追加 sign-off
			setAlwaysSignOff: (signOff: boolean) => updateState({ alwaysSignOff: signOff }),
			// 设置提交时是否允许跳过钩子校验
			setAllowNoVerifyCommit: (allow: boolean) => updateState({ allowNoVerifyCommit: allow }),
			// 设置丢弃更改前是否二次确认
			setConfirmDiscard: (confirm: boolean) => updateState({ confirmDiscard: confirm }),
			// 设置创建空提交前是否二次确认
			setConfirmEmptyCommits: (confirm: boolean) => updateState({ confirmEmptyCommits: confirm }),
			// 切换仓库可见性（'main' 或参考根 rootKey）
			toggleRepoVisibility: (rootKey: string) =>
				updateState({
					hiddenRepos: state.hiddenRepos.includes(rootKey)
						? state.hiddenRepos.filter((k) => k !== rootKey)
						: [...state.hiddenRepos, rootKey],
				}),
			// 设置画布引用过滤（空串 = 当前 HEAD 全量历史）
			setGraphRefFilter: (ref: string) => updateState({ graphRefFilter: ref }),
			// 设置画布是否展示「待拉取」分组
			setGraphShowIncoming: (show: boolean) => updateState({ graphShowIncoming: show }),
			// 设置画布是否展示「待推送」分组
			setGraphShowOutgoing: (show: boolean) => updateState({ graphShowOutgoing: show }),
			// 恢复全部默认偏好
			reset: () => updateState({ ...DEFAULT_STATE, hiddenRepos: [] }),
		}),
		[snapshot],
	);
}
