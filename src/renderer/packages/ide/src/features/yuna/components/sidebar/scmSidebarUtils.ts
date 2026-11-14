import type { TFunction } from '../../i18n';
import type { ScmMenuItem } from './ScmContextMenu';
import type { ScmViewMode, ScmViewSortKey } from '../../hooks/useScmViewPrefs';

/** 画布引用过滤的「全部引用」选项键（非空避免与空过滤值冲突） */
export const GRAPH_REF_ALL = '__all__';

/** 画布仓库选择项 */
export interface ScmGraphRepoOption {
	rootKey: string;
	name: string;
}

/**
 * 在容器内按选择器顺序移动焦点到相邻元素（dir=1 下一个 / -1 上一个；边界夹取）。
 * 非原生可聚焦元素（如组头 div）临时补 tabIndex=-1 以便 focus()。
 */
export function focusAdjacentElement(container: HTMLElement, selector: string, dir: 1 | -1): void {
	const els = Array.from(container.querySelectorAll<HTMLElement>(selector));
	if (els.length === 0) {
		return;
	}
	const active = document.activeElement as HTMLElement | null;
	const cur = active ? els.findIndex((el) => el === active || el.contains(active)) : -1;
	const nextIdx = dir === 1 ? Math.min(els.length - 1, cur + 1) : Math.max(0, cur < 0 ? 0 : cur - 1);
	const target = els[nextIdx];
	if (!target) {
		return;
	}
	if (target.tabIndex < 0) {
		target.tabIndex = -1;
	}
	target.focus();
}

/** 空白区域右键菜单数据源 */
export interface ScmViewMenuSource {
	/** 文案函数 */
	t: TFunction;
	/** 画布仓库选择列表 */
	graphRepos: readonly ScmGraphRepoOption[];
	/** 已隐藏仓库根键 */
	hiddenRepos: readonly string[];
	/** 变更面板视图模式 */
	viewMode: ScmViewMode;
	/** 列表模式排序键 */
	sortKey: ScmViewSortKey;
	/** 是否恒显行内操作 */
	alwaysShowActions: boolean;
	/** 是否自动定位活动文件 */
	autoReveal: boolean;
	/** 切换仓库可见性 */
	toggleRepoVisibility: (rootKey: string) => void;
	/** 切换视图模式 */
	setViewMode: (mode: ScmViewMode) => void;
	/** 切换排序键 */
	setSortKey: (key: ScmViewSortKey) => void;
	/** 切换恒显行内操作 */
	setAlwaysShowActions: (value: boolean) => void;
	/** 切换自动定位 */
	setAutoReveal: (value: boolean) => void;
}

/** 空白区域右键菜单项：存储库子菜单（多仓库可见性切换）+ 视图模式 + 排序键 */
export function buildScmViewMenuItems(source: ScmViewMenuSource): ScmMenuItem[] {
	const { t, graphRepos, hiddenRepos, viewMode, sortKey, alwaysShowActions, autoReveal } = source;
	const items: ScmMenuItem[] = [];
	// 存储库子菜单：仅多仓库时展示；勾选 = 当前可见；仅剩一个可见仓库时禁用隐藏动作
	if (graphRepos.length > 1) {
		const visibleCount = graphRepos.filter((r) => !hiddenRepos.includes(r.rootKey)).length;
		items.push({
			key: 'repositories',
			label: t('scm.viewSort.repositories'),
			children: graphRepos.map((r) => {
				const visible = !hiddenRepos.includes(r.rootKey);
				return {
					key: r.rootKey,
					label: r.name,
					checked: visible,
					disabled: visible && visibleCount <= 1,
					onClick: () => source.toggleRepoVisibility(r.rootKey),
				};
			}),
		});
	}
	items.push(
		// 视图模式组：树/列表互斥勾选
		{
			key: 'viewTree',
			label: t('scm.viewSort.viewAsTree'),
			checked: viewMode === 'tree',
			separatorBefore: true,
			onClick: () => source.setViewMode('tree'),
		},
		{
			key: 'viewList',
			label: t('scm.viewSort.viewAsList'),
			checked: viewMode === 'list',
			onClick: () => source.setViewMode('list'),
		},
		// 排序组：仅列表模式生效（树模式固定目录优先 + 名称），与源码管理视图行为一致
		{
			key: 'sortPath',
			label: t('scm.viewSort.sortByPath'),
			checked: sortKey === 'path',
			disabled: viewMode !== 'list',
			separatorBefore: true,
			onClick: () => source.setSortKey('path'),
		},
		{
			key: 'sortName',
			label: t('scm.viewSort.sortByName'),
			checked: sortKey === 'name',
			disabled: viewMode !== 'list',
			onClick: () => source.setSortKey('name'),
		},
		{
			key: 'sortStatus',
			label: t('scm.viewSort.sortByStatus'),
			checked: sortKey === 'status',
			disabled: viewMode !== 'list',
			onClick: () => source.setSortKey('status'),
		},
		// 恒显行内操作开关（scm.alwaysShowActions）
		{
			key: 'alwaysShowActions',
			label: t('scm.viewSort.alwaysShowActions'),
			checked: alwaysShowActions,
			separatorBefore: true,
			onClick: () => source.setAlwaysShowActions(!alwaysShowActions),
		},
		// 自动定位活动文件开关（scm.autoReveal）
		{
			key: 'autoReveal',
			label: t('scm.viewSort.autoReveal'),
			checked: autoReveal,
			onClick: () => source.setAutoReveal(!autoReveal),
		},
	);
	return items;
}
