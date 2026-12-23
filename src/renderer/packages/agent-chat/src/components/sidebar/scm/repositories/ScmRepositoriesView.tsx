/**
 * 存储库视图 — 多仓库列表、可展开工件分组与条目右键菜单。
 *
 * 仅负责展示与事件转发；数据装配由 useScmRepositoriesData 承担。
 */

import { useCallback, useMemo, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { useI18n } from '../../../../i18n';
import { ScmContextMenu, type ScmMenuItem } from '../../ScmContextMenu';
import { readStashIndex } from './artifactGroups';
import { ScmRepositoriesRepoHeader } from './ScmRepositoriesRepoHeader';
import { buildScmArtifactMenuItems } from './scmRepositoriesMenu';
import type {
	ScmArtifactGroupId,
	ScmArtifactItem,
	ScmRepositoriesActions,
	ScmRepositoriesByRoot,
	ScmRepositoriesErrorByRoot,
	ScmRepositoriesLoadingByRoot,
	ScmRepositoriesRepoView,
	ScmRepositoryArtifactGroup,
} from './types';

/** 分组条目前缀标记 */
const ITEM_MARKS: Record<ScmArtifactGroupId, string> = {
	branches: '⎇',
	remoteBranches: '☁',
	tags: '◆',
	stashes: '⚑',
	worktrees: '▣',
};

/** 菜单锚点与菜单项 */
interface ScmReposMenuState {
	/** 视口横坐标 */
	x: number;
	/** 视口纵坐标 */
	y: number;
	/** 菜单项 */
	items: ScmMenuItem[];
}

/** 存储库视图属性 */
export interface ScmRepositoriesViewProps {
	/** 仓库列表 */
	repos: readonly ScmRepositoriesRepoView[];
	/** 每个仓库的工件分组 */
	byRoot: ScmRepositoriesByRoot;
	/** 每个仓库的加载态 */
	loadingByRoot: ScmRepositoriesLoadingByRoot;
	/** 每个仓库的错误态 */
	errorByRoot?: ScmRepositoriesErrorByRoot;
	/** 工件动作集合 */
	actions: ScmRepositoriesActions;
	/** 首次展开仓库时请求加载 */
	onExpandRepo?(rootKey: string): void;
	/** 刷新单个仓库 */
	onRefreshRepo?(rootKey: string): void;
}

/** 存储库视图 */
export function ScmRepositoriesView({
	repos,
	byRoot,
	loadingByRoot,
	errorByRoot,
	actions,
	onExpandRepo,
	onRefreshRepo,
}: ScmRepositoriesViewProps) {
	const { t } = useI18n();
	// 已展开的仓库根集合
	const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set<string>());
	// 条目右键菜单态
	const [menu, setMenu] = useState<ScmReposMenuState | null>(null);

	/** 切换仓库展开并在首次展开时通知加载 */
	const handleToggleRepo = useCallback(
		(rootKey: string) => {
			const willExpand = !expanded.has(rootKey);
			setExpanded((prev) => {
				const next = new Set(prev);
				if (willExpand) {
					next.add(rootKey);
				} else {
					next.delete(rootKey);
				}
				return next;
			});
			if (willExpand) {
				onExpandRepo?.(rootKey);
			}
		},
		[expanded, onExpandRepo],
	);

	/** 条目单击：引用类检出，储藏应用，工作树打开 */
	const activateItem = useCallback(
		(rootKey: string, groupId: ScmArtifactGroupId, item: ScmArtifactItem) => {
			if (groupId === 'stashes') {
				actions.onStashApply(rootKey, readStashIndex(item));
				return;
			}
			if (groupId === 'worktrees') {
				actions.onOpenWorktree(rootKey, item.label);
				return;
			}
			actions.onCheckout(rootKey, item.ref ?? item.label);
		},
		[actions],
	);

	/** 打开条目右键菜单 */
	const openItemMenu = useCallback(
		(rootKey: string, groupId: ScmArtifactGroupId, item: ScmArtifactItem, event: ReactMouseEvent) => {
			event.preventDefault();
			event.stopPropagation();
			setMenu({
				x: event.clientX,
				y: event.clientY,
				items: buildScmArtifactMenuItems({ t, rootKey, groupId, item, actions }),
			});
		},
		[actions, t],
	);

	/** 关闭右键菜单 */
	const closeMenu = useCallback(() => setMenu(null), []);

	/** 仓库渲染条目（派生展开态、数据与状态） */
	const repoEntries = useMemo(
		() =>
			repos.map((repo) => ({
				repo,
				expanded: expanded.has(repo.rootKey),
				groups: byRoot[repo.rootKey],
				loading: loadingByRoot[repo.rootKey] === true,
				error: errorByRoot?.[repo.rootKey] ?? null,
			})),
		[repos, expanded, byRoot, loadingByRoot, errorByRoot],
	);

	/** 渲染单个工件条目 */
	const renderItem = (rootKey: string, groupId: ScmArtifactGroupId, item: ScmArtifactItem) => (
		<button
			key={item.id}
			type="button"
			className={`ref-scmv-repos-item${item.current ? ' is-current' : ''}`}
			data-group={groupId}
			title={item.description || item.message || item.label}
			onClick={() => activateItem(rootKey, groupId, item)}
			onContextMenu={(event) => openItemMenu(rootKey, groupId, item, event)}
		>
			<span className="ref-scmv-repos-item-mark" aria-hidden="true">
				{ITEM_MARKS[groupId]}
			</span>
			<span className="ref-scmv-repos-item-label">{item.label}</span>
			{item.description ? <span className="ref-scmv-repos-item-desc">{item.description}</span> : null}
			{item.date ? <span className="ref-scmv-repos-item-date">{item.date}</span> : null}
			{item.current ? <span className="ref-scmv-repos-item-current">✓</span> : null}
		</button>
	);

	/** 渲染单个工件分组 */
	const renderGroup = (rootKey: string, group: ScmRepositoryArtifactGroup) => (
		<div key={group.id} className="ref-scmv-repos-group" data-group={group.id}>
			<div className="ref-scmv-repos-group-head">
				<span className="ref-scmv-repos-group-label">{t(group.labelKey)}</span>
				<span className="ref-scmv-repos-group-count">{group.items.length}</span>
				{group.id === 'tags' ? (
					<button
						type="button"
						className="ref-scmv-repos-group-action"
						title="Create Tag"
						aria-label="Create Tag"
						onClick={(event) => {
							event.stopPropagation();
							actions.onCreateTag(rootKey);
						}}
					>
						+
					</button>
				) : null}
			</div>
			{group.items.length === 0 ? (
				<div className="ref-scmv-repos-empty">—</div>
			) : (
				group.items.map((item) => renderItem(rootKey, group.id, item))
			)}
		</div>
	);

	return (
		<div className="ref-scmv-repos">
			{repoEntries.map((entry) => (
				<section
					key={entry.repo.rootKey}
					className={`ref-scmv-repos-repo${entry.expanded ? ' is-expanded' : ''}`}
				>
					<ScmRepositoriesRepoHeader
						repo={entry.repo}
						expanded={entry.expanded}
						onToggle={handleToggleRepo}
						onRefresh={onRefreshRepo}
						refreshLabel={t('scm.action.refresh')}
					/>
					{entry.expanded ? (
						<div className="ref-scmv-repos-body">
							{entry.loading && !entry.groups?.length ? (
								<div className="ref-scmv-repos-loading">{t('common.loading')}</div>
							) : null}
							{entry.error ? (
								<div className="ref-scmv-repos-error" title={entry.error}>
									{t('scm.errAction')}
								</div>
							) : null}
							{entry.groups && entry.groups.length > 0
								? entry.groups.map((group) => renderGroup(entry.repo.rootKey, group))
								: null}
							{!entry.loading && (!entry.groups || entry.groups.length === 0) ? (
								<div className="ref-scmv-repos-empty">—</div>
							) : null}
						</div>
					) : null}
				</section>
			))}
			{menu ? <ScmContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={closeMenu} /> : null}
		</div>
	);
}
