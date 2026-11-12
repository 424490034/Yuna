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
import type { ScmGroup, ScmGroupId, ScmRepositoryModel, ScmResource } from './types';
import type { ScmRepoGroupHandlers, ScmRepoRowHandlers } from './scmGroupTypes';
import type { ScmRowMenuState, ScmRowMenu } from './useScmRowMenu';
import type { ScmStatusInput } from './viewModel';
import { buildRepositoryModel } from './viewModel';
import { buildScmGroupActionMap } from './scmGroupActions';
import { useScmRowMenu } from './useScmRowMenu';
import { useScmTreeSelection, type ScmTreeSelection } from './useScmTreeSelection';
import { useScmViewPrefs } from '../../../hooks/useScmViewPrefs';

/** 仓库视图模型入参 */
export interface ScmRepoViewModelParams {
	/** 国际化函数 */
	t: TFunction;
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

/** 仓库视图模型 hook */
export function useScmRepoViewModel(params: ScmRepoViewModelParams): ScmRepoViewModel {
	const { t, busy, rootKey, name, isRepo, status, sync, revealRel, rowHandlers, groupHandlers } = params;
	// 组容器引用（可见行顺序来源）
	const containerRef = useRef<HTMLDivElement>(null);
	// 分组折叠态
	const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
	// 行右键菜单
	const rowMenuState: ScmRowMenu = useScmRowMenu(t, rowHandlers);
	// 未跟踪文件展示方式与暂存分组常显偏好
	const { untrackedChanges, alwaysShowStagedChangesGroup } = useScmViewPrefs();

	// 全量变更路径（分组顺序）
	const allRels = useMemo(
		() => [...status.conflictRels, ...status.stagedRels, ...status.unstagedRels, ...status.untrackedRels],
		[status]
	);
	// 树选择适配
	const selection = useScmTreeSelection({ allRels, containerRef });
	// 仓库模型（未跟踪并入「更改」分组）
	const model = useMemo(
		() =>
			buildRepositoryModel({
				rootKey,
				name,
				isRepo,
				status,
				untrackedChanges,
				alwaysShowStagedChangesGroup,
				sync: sync ? { hasUpstream: sync.hasUpstream, ahead: sync.ahead, behind: sync.behind, upstream: sync.branch } : undefined,
			}),
		[rootKey, name, isRepo, status, sync, untrackedChanges, alwaysShowStagedChangesGroup]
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
		[model, selection, collapsedGroups, toggleGroup, setAllCollapsed, groupActions, rowActions, onMiddleClick, rowMenuState, labels]
	);
}
