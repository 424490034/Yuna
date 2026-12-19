/**
 * SCM 仓库视图模型 hook：分组、选择、行菜单与行内动作的统一装配。
 *
 * 主项目组与参考根组共享同一套视图装配，差异仅由回调注入。
 */

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { TFunction } from '../../../i18n';
import type { ScmMenuItem } from '../ScmContextMenu';
import type { ScmGroupAction } from './ScmGroupHeader';
import type { ScmRowActions as ScmViewRowActions } from './ScmChangesView';
import type { ScmResourceTreeLabels } from './ScmResourceTree';
import type { GitSyncSummary } from '../../../hooks/useGitIntegration';
import type { ScmGroup, ScmGroupId, ScmOperationState, ScmRepositoryModel, ScmResource } from './types';
import type { ScmRepoGroupHandlers, ScmRepoRowHandlers } from './scmGroupTypes';
import type { ScmRowMenuState, ScmRowMenu } from './useScmRowMenu';
import type { ScmStatusInput } from './viewModel';
import { buildRepositoryModel } from './viewModel';
import { buildScmGroupActionMap } from './scmGroupActions';
import { useScmRowMenu } from './useScmRowMenu';
import { useScmTreeSelection, type ScmTreeSelection } from './useScmTreeSelection';
import { useScmViewPrefs } from '../../../hooks/useScmViewPrefs';

/** 仓库操作状态快照（git:repoState 响应中的展示字段） */
export interface ScmRepoStateSnapshot {
	/** 进行中的操作类型 */
	operation: ScmOperationState;
	/** 是否分离头指针 */
	isDetached: boolean;
	/** 是否已有 HEAD 提交 */
	hasHead: boolean;
	/** 上游分支全名（无上游为空串） */
	upstream: string;
	/** 领先上游提交数 */
	ahead: number;
	/** 落后上游提交数 */
	behind: number;
	/** 变基进行中的提交信息（非变基为空串） */
	rebaseCommitMessage: string;
}

/** 仓库视图模型入参 */
export interface ScmRepoViewModelParams {
	/** 国际化函数 */
	t: TFunction;
	/** shell 通道（仓库操作状态查询） */
	shell?: NonNullable<Window['yunaShell']>;
	/** 是否有写操作进行中 */
	busy: boolean;
	/** 仓库根键 */
	rootKey: string;
	/** 仓库展示名 */
	name: string;
	/** 是否 git 仓库 */
	isRepo: boolean;
	/** 变更分区 */
	status: ScmStatusInput;
	/** 上游同步摘要 */
	sync?: GitSyncSummary;
	/** 自动定位目标行 */
	revealRel?: string;
	/** 行级回调 */
	rowHandlers: ScmRepoRowHandlers;
	/** 分组级回调 */
	groupHandlers: ScmRepoGroupHandlers;
}

/** 仓库视图模型结果 */
export interface ScmRepoViewModel {
	/** 组容器引用 */
	containerRef: RefObject<HTMLDivElement | null>;
	/** 仓库模型 */
	model: ScmRepositoryModel;
	/** 仓库操作状态快照 */
	repoState: ScmRepoStateSnapshot | null;
	/** 重新拉取仓库操作状态 */
	reloadRepoState(): Promise<void>;
	/** 树选择上下文 */
	selection: ScmTreeSelection;
	/** 折叠分组 */
	collapsedGroups: ReadonlySet<ScmGroupId>;
	/** 切换分组折叠 */
	toggleGroup(id: ScmGroupId): void;
	/** 批量折叠/展开全部分组 */
	setAllCollapsed(collapsed: boolean): void;
	/** 取分组动作 */
	groupActions(group: ScmGroup): ScmGroupAction[];
	/** 取行内动作 */
	rowActions(resource: ScmResource): ScmViewRowActions;
	/** 中键聚合 Diff */
	onMiddleClick(resource: ScmResource): void;
	/** 行右键菜单锚点 */
	rowMenu: ScmRowMenuState | null;
	/** 行右键菜单项 */
	rowMenuItems: ScmMenuItem[];
	/** 关闭行右键菜单 */
	closeRowMenu(): void;
	/** 树无障碍文案 */
	labels: ScmResourceTreeLabels;
}

/** 全部折叠分组 id */
const GROUP_IDS = ['merge', 'index', 'workingTree', 'untracked'] as const;

/** 收窄仓库操作状态（未知值回落 none） */
function toOperationState(value: unknown): ScmOperationState {
	switch (value) {
		case 'merge':
		case 'rebase-merge':
		case 'rebase-apply':
		case 'cherry-pick':
		case 'revert':
			return value;
		default:
			return 'none';
	}
}

/** 仓库视图模型 hook */
export function useScmRepoViewModel(params: ScmRepoViewModelParams): ScmRepoViewModel {
	const { t, shell, busy, rootKey, name, isRepo, status, sync, revealRel, rowHandlers, groupHandlers } = params;
	// 组容器引用（可见行顺序来源）
	const containerRef = useRef<HTMLDivElement>(null);
	// 分组折叠态
	const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
	// 仓库操作状态（失败保持缺省，不阻断视图）
	const [repoState, setRepoState] = useState<ScmRepoStateSnapshot | null>(null);
	// 树选择上下文引用（延迟绑定：菜单解析器在 selection 初始化前声明，调用发生在右键时刻）
	const selectionRef = useRef<ScmTreeSelection | null>(null);
	// 行右键菜单（多选右键时解析未跟踪分区选中集合，供「添加到 .gitignore」批量携带）
	const resolveMenuSelection = useCallback(
		() => (selectionRef.current && selectionRef.current.selected.size > 1 ? Array.from(selectionRef.current.selected) : []),
		[]
	);
	const rowMenuState: ScmRowMenu = useScmRowMenu(t, rowHandlers, { resolveSelection: resolveMenuSelection });
	// 未跟踪文件展示方式与暂存分组常显偏好
	const { untrackedChanges, alwaysShowStagedChangesGroup } = useScmViewPrefs();

	/** 拉取仓库操作状态：与状态刷新同口径触发，错误静默保留缺省值 */
	const reloadRepoState = useCallback(async () => {
		if (!shell || !isRepo) {
			return;
		}
		try {
			const r = (await shell.invoke('git:repoState', rootKey)) as {
				ok?: boolean;
				state?: unknown;
				isDetached?: boolean;
				hasHead?: boolean;
				upstream?: string;
				ahead?: number;
				behind?: number;
				rebaseCommitMessage?: string;
			};
			if (r?.ok !== true) {
				return;
			}
			setRepoState({
				operation: toOperationState(r.state),
				isDetached: r.isDetached === true,
				hasHead: r.hasHead !== false,
				upstream: typeof r.upstream === 'string' ? r.upstream : '',
				ahead: typeof r.ahead === 'number' ? r.ahead : 0,
				behind: typeof r.behind === 'number' ? r.behind : 0,
				rebaseCommitMessage: typeof r.rebaseCommitMessage === 'string' ? r.rebaseCommitMessage : '',
			});
		} catch {
			// info 状态探测失败时保留缺省值
		}
	}, [shell, rootKey, isRepo]);

	// 状态刷新后同步仓库操作状态
	useEffect(() => {
		void reloadRepoState();
	}, [reloadRepoState, status]);

	// 全量变更路径（分组顺序）
	const allRels = useMemo(
		() => [...status.conflictRels, ...status.stagedRels, ...status.unstagedRels, ...status.untrackedRels],
		[status]
	);
	// 树选择适配
	const selection = useScmTreeSelection({ allRels, containerRef });
	// 同步最新选择上下文（供右键菜单解析器读取）
	selectionRef.current = selection;
	// 仓库模型（未跟踪并入「更改」分组）
	const model = useMemo(
		() =>
			buildRepositoryModel({
				rootKey,
				name,
				isRepo,
				status,
				operation: repoState?.operation,
				isDetached: repoState?.isDetached,
				hasHead: repoState?.hasHead,
				untrackedChanges,
				alwaysShowStagedChangesGroup,
				sync: repoState
					? {
							hasUpstream: repoState.upstream.length > 0,
							ahead: repoState.ahead,
							behind: repoState.behind,
							upstream: repoState.upstream,
						}
					: sync
						? { hasUpstream: sync.hasUpstream, ahead: sync.ahead, behind: sync.behind, upstream: sync.branch }
						: undefined,
			}),
		[rootKey, name, isRepo, status, sync, repoState, untrackedChanges, alwaysShowStagedChangesGroup]
	);
	// 折叠分组集合
	const collapsedGroups = useMemo(() => {
		const set = new Set<ScmGroupId>();
		for (const id of GROUP_IDS) {
			if (collapsedSections[id]) {
				set.add(id);
			}
		}
		return set;
	}, [collapsedSections]);

	/** 切换分组折叠 */
	const toggleGroup = useCallback((id: ScmGroupId) => {
		setCollapsedSections((prev) => ({ ...prev, [id]: !prev[id] }));
	}, []);

	/** 批量折叠/展开全部分组 */
	const setAllCollapsed = useCallback((collapsed: boolean) => {
		setCollapsedSections({
			merge: collapsed,
			index: collapsed,
			workingTree: collapsed,
			untracked: collapsed,
		});
	}, []);

	// 变更集变化后清理失效选中
	const pruneSelection = selection.prune;
	useEffect(() => {
		pruneSelection(new Set(allRels));
	}, [pruneSelection, allRels]);

	// 自动定位：目标行所在分组若被折叠则展开
	useEffect(() => {
		if (!revealRel) {
			return;
		}
		const id = status.conflictRels.includes(revealRel)
			? 'merge'
			: status.stagedRels.includes(revealRel)
				? 'index'
				: status.unstagedRels.includes(revealRel) || status.untrackedRels.includes(revealRel)
					? 'workingTree'
					: null;
		if (id) {
			setCollapsedSections((prev) => (prev[id] ? { ...prev, [id]: false } : prev));
		}
	}, [revealRel, status]);

	// 分组动作表
	const groupActionMap = useMemo(
		() =>
			buildScmGroupActionMap({
				t,
				busy,
				mergeRels: status.conflictRels,
				stagedRels: status.stagedRels,
				unstagedRels: status.unstagedRels,
				untrackedRels: status.untrackedRels,
				onStageFiles: groupHandlers.onStageFiles,
				onUnstageAll: groupHandlers.onUnstageAll,
				onStageAll: groupHandlers.onStageAll,
				onDiscardAll: groupHandlers.onDiscardAll,
				onOpenMultiDiff: groupHandlers.onOpenMultiDiff,
			}),
		[t, busy, status, groupHandlers]
	);
	/** 取分组动作 */
	const groupActions = useCallback((group: ScmGroup) => groupActionMap[group.id], [groupActionMap]);

	/** 取行内动作 */
	const rowActions = useCallback(
		(resource: ScmResource): ScmViewRowActions => {
			const stageable = resource.state === 'workingTree' || resource.state === 'untracked';
			return {
				onOpenFile: () => rowHandlers.onOpenFile(resource.rel),
				onStage: stageable ? () => rowHandlers.onStage(resource.rel) : undefined,
				onUnstage: resource.state === 'index' ? () => rowHandlers.onUnstage(resource.rel) : undefined,
				onDiscard: stageable ? () => rowHandlers.onDiscard(resource.rel) : undefined,
				onContextMenu: (event) => rowMenuState.openRowMenu(resource, event),
			};
		},
		[rowHandlers, rowMenuState]
	);

	/** 中键聚合多文件 Diff */
	const onMiddleClick = useCallback(
		(resource: ScmResource) => {
			if (!groupHandlers.onOpenMultiDiff) {
				return;
			}
			const rels = selection.selected.size > 1 && selection.selected.has(resource.rel) ? Array.from(selection.selected) : [resource.rel];
			groupHandlers.onOpenMultiDiff(rels);
		},
		[groupHandlers, selection.selected]
	);

	/** 树无障碍文案 */
	const labels = useMemo(
		() => ({
			folder: t('settings.plugins.sourceKind.directory'),
			expand: t('explorer.expandDir'),
			collapse: t('explorer.collapseDir'),
		}),
		[t]
	);

	return useMemo(
		() => ({
			containerRef,
			model,
			repoState,
			reloadRepoState,
			selection,
			collapsedGroups,
			toggleGroup,
			setAllCollapsed,
			groupActions,
			rowActions,
			onMiddleClick,
			...rowMenuState,
			labels,
		}),
		[model, repoState, reloadRepoState, selection, collapsedGroups, toggleGroup, setAllCollapsed, groupActions, rowActions, onMiddleClick, rowMenuState, labels]
	);
}
