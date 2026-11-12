/**
 * SCM 标题栏「视图与排序」菜单构建：
 * 仓库可见性、树/列表视图、排序键与恒显操作开关，标题按钮与空白区域右键共用。
 */

import type { TFunction } from '../../../i18n';
import type { ScmMenuItem } from '../ScmContextMenu';
import type { ScmSortKey, ScmViewMode } from './types';

/** 可切换可见性的仓库选项 */
export interface ScmTitleMenuRepo {
	/** 仓库根标识 */
	rootKey: string;
	/** 仓库展示名 */
	name: string;
}

/** 标题菜单构建入参 */
export interface ScmTitleMenuInput {
	/** 翻译函数 */
	t: TFunction;
	/** 仓库列表 */
	repos: readonly ScmTitleMenuRepo[];
	/** 已隐藏的仓库根 */
	hiddenRepos: readonly string[];
	/** 当前视图模式 */
	viewMode: ScmViewMode;
	/** 当前排序键 */
	sortKey: ScmSortKey;
	/** 是否恒显行内操作 */
	alwaysShowActions: boolean;
	/** 是否自动定位活动文件 */
	autoReveal: boolean;
	/** 切换仓库可见性 */
	onToggleRepo(rootKey: string): void;
	/** 切换视图模式 */
	onViewMode(mode: ScmViewMode): void;
	/** 切换排序键 */
	onSortKey(key: ScmSortKey): void;
	/** 切换恒显行内操作 */
	onToggleAlwaysShowActions(): void;
	/** 切换自动定位 */
	onToggleAutoReveal(): void;
}

/**
 * 构建标题菜单项：仓库子菜单仅多仓库展示，排序项仅列表模式可用。
 * @param input 菜单数据与动作
 */
export function buildScmTitleMenuItems(input: ScmTitleMenuInput): ScmMenuItem[] {
	const { t, repos, hiddenRepos, viewMode, sortKey, alwaysShowActions, autoReveal } = input;
	// 菜单项集合（按分组顺序追加）
	const items: ScmMenuItem[] = [];
	// 仓库子菜单：仅多仓库时展示；勾选 = 可见；至少保留一个可见仓库
	if (repos.length > 1) {
		const visibleCount = repos.filter((repo) => !hiddenRepos.includes(repo.rootKey)).length;
		items.push({
			key: 'repositories',
			label: t('scm.viewSort.repositories'),
			children: repos.map((repo) => {
				const visible = !hiddenRepos.includes(repo.rootKey);
				return {
					key: repo.rootKey,
					label: repo.name,
					checked: visible,
					disabled: visible && visibleCount <= 1,
					onClick: () => input.onToggleRepo(repo.rootKey),
				};
			}),
		});
	}
	// 视图模式组：树/列表互斥勾选
	items.push(
		{
			key: 'viewTree',
			label: t('scm.viewSort.viewAsTree'),
			checked: viewMode === 'tree',
			separatorBefore: true,
			onClick: () => input.onViewMode('tree'),
		},
		{
			key: 'viewList',
			label: t('scm.viewSort.viewAsList'),
			checked: viewMode === 'list',
			onClick: () => input.onViewMode('list'),
		},
	);
	// 排序组：仅列表模式生效
	const sortDisabled = viewMode !== 'list';
	items.push(
		{
			key: 'sortName',
			label: t('scm.viewSort.sortByName'),
			checked: sortKey === 'name',
			disabled: sortDisabled,
			separatorBefore: true,
			onClick: () => input.onSortKey('name'),
		},
		{
			key: 'sortPath',
			label: t('scm.viewSort.sortByPath'),
			checked: sortKey === 'path',
			disabled: sortDisabled,
			onClick: () => input.onSortKey('path'),
		},
		{
			key: 'sortStatus',
			label: t('scm.viewSort.sortByStatus'),
			checked: sortKey === 'status',
			disabled: sortDisabled,
			onClick: () => input.onSortKey('status'),
		},
	);
	// 视图开关组
	items.push(
		{
			key: 'alwaysShowActions',
			label: t('scm.viewSort.alwaysShowActions'),
			checked: alwaysShowActions,
			separatorBefore: true,
			onClick: input.onToggleAlwaysShowActions,
		},
		{
			key: 'autoReveal',
			label: t('scm.viewSort.autoReveal'),
			checked: autoReveal,
			onClick: input.onToggleAutoReveal,
		},
	);
	return items;
}
