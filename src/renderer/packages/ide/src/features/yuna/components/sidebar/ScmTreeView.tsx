import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScmChangeRow, type ScmRowActions, type ScmRowSelection } from './ScmChangeRow';
import { ScmContextMenu, type ScmMenuItem } from '../../../../../../agent-chat/src/components/sidebar/ScmContextMenu';
import { ScmTreeNodes, FALLBACK_XY, type ScmSection } from './ScmTreeNodes';
import { useI18n } from '../../../../../../agent-chat/src/i18n';
import type { GitPathStatusMap } from '../../../../../../agent-chat/src/explorer/types';
import { buildScmTree, sortScmPaths, type ScmPathSortKey } from '../../../../../../agent-chat/src/utils/scmResourceTree';
import type { ScmViewMode } from '../../../../../../agent-chat/src/hooks/useScmViewPrefs';

/** 分区类型（含未跟踪）由 ScmTreeNodes 定义，此处透传导出以兼容既有引用 */
export type { ScmSection } from './ScmTreeNodes';

type Props = {
	/** 该分区扁平相对路径列表 */
	paths: readonly string[];
	/** 路径 → { xy, label }（行徽标真实状态源） */
	pathStatus: GitPathStatusMap;
	/** 分区 */
	section: ScmSection;
	/** 行操作（与 ScmChangeRow 同形状） */
	actions: ScmRowActions;
	/** 视图模式（tree = 文件夹树；list = 平铺列表；缺省 tree） */
	viewMode?: ScmViewMode;
	/** 列表模式排序键（仅列表模式生效；树模式固定目录优先 + 名称） */
	sortKey?: ScmPathSortKey;
	/** 行选中上下文（组级多选/键盘导览；缺省时不启用） */
	selection?: ScmRowSelection;
	/** 自动定位目标行（活动文件 rel；树模式展开祖先目录并滚动到该行） */
	revealRel?: string;
};

/**
 * SCM 分区分组视图：树模式为可折叠文件夹树（单子目录链压缩），
 * 列表模式为按所选键排序的平铺文件列表；叶子文件复用 ScmChangeRow 保持行操作/右键菜单能力。
 */
export const ScmTreeView = memo(function ScmTreeView({ paths, pathStatus, section, actions, viewMode = 'tree', sortKey = 'path', selection, revealRel }: Props) {
	const { t } = useI18n();
	// 构建压缩后的文件夹树（路径变化时重建；仅树模式消费，列表模式跳过建树开销）
	const tree = useMemo(() => (viewMode === 'tree' ? buildScmTree(paths, true) : []), [viewMode, paths]);
	// 列表模式排序结果（状态标签作 status 排序键，与行徽标同口径）
	const sortedPaths = useMemo(
		() => (viewMode === 'list' ? sortScmPaths(paths, sortKey, (rel) => pathStatus[rel]?.label ?? '') : []),
		[viewMode, sortKey, paths, pathStatus],
	);
	// 目录折叠态（key = 目录完整相对路径）
	const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
	// 本视图根容器 ref（自动定位滚动限定在自身，避免多面板误滚动）
	const treeRef = useRef<HTMLDivElement>(null);

	/** 切换目录展开/折叠（不可变更新 Set） */
	const toggleDir = useCallback((rel: string) => {
		setCollapsed((prev) => {
			const next = new Set(prev);
			if (next.has(rel)) {
				next.delete(rel);
			} else {
				next.add(rel);
			}
			return next;
		});
	}, []);

	// 目录行右键菜单锚点（rel = 目标目录）
	const [dirMenu, setDirMenu] = useState<{ x: number; y: number; rel: string } | null>(null);

	/** 目录右键菜单项（按分区裁剪；文件夹路径直接交给 git add/restore 语义） */
	const dirMenuItems = useMemo((): ScmMenuItem[] => {
		if (!dirMenu) {
			return [];
		}
		const rel = dirMenu.rel;
		const items: ScmMenuItem[] = [];
		if (section === 'staged') {
			items.push({ key: 'unstage', label: t('scm.ctx.unstage'), onClick: () => actions.unstage(rel) });
		} else if (section === 'unstaged' || section === 'untracked') {
			items.push({ key: 'stage', label: t('scm.ctx.stage'), onClick: () => actions.stage(rel) });
		}
		const discardFolder = actions.discardFolder;
		if ((section === 'unstaged' || section === 'conflict' || section === 'untracked') && discardFolder) {
			items.push({ key: 'discard', label: t('scm.ctx.discard'), danger: true, onClick: () => discardFolder(rel) });
		}
		items.push(
			{ key: 'copyPath', label: t('scm.ctx.copyPath'), separatorBefore: items.length > 0, onClick: () => actions.copyPath(rel) },
			{ key: 'reveal', label: t('explorer.ctx.revealInExplorer'), onClick: () => actions.reveal(rel) },
		);
		return items;
	}, [dirMenu, section, actions, t]);

	// info 自动定位：revealRel 变化时（树模式）展开祖先目录并滚动到该行（列表模式仅滚动）
	useEffect(() => {
		if (!revealRel) {
			return;
		}
		if (viewMode === 'tree') {
			const segs = revealRel.replace(/\\/g, '/').split('/').filter(Boolean);
			if (segs.length > 1) {
				const ancestors: string[] = [];
				let prefix = '';
				for (let i = 0; i < segs.length - 1; i += 1) {
					prefix = prefix ? `${prefix}/${segs[i]}` : segs[i]!;
					ancestors.push(prefix);
				}
				setCollapsed((prev) => {
					const next = new Set(prev);
					let changed = false;
					for (const a of ancestors) {
						if (next.has(a)) {
							next.delete(a);
							changed = true;
						}
					}
					return changed ? next : prev;
				});
			}
		}
		// info 展开后下一帧滚动到目标行（限定本容器）
		const id = window.requestAnimationFrame(() => {
			treeRef.current?.querySelector<HTMLElement>(`.ref-scm-row[data-rel="${CSS.escape(revealRel)}"]`)?.scrollIntoView({ block: 'nearest' });
		});
		return () => window.cancelAnimationFrame(id);
	}, [revealRel, viewMode]);

	// 列表模式：平铺渲染排序后的变更行
	if (viewMode === 'list') {
		return (
			<div className="ref-scm-tree ref-scm-tree--list" ref={treeRef} role="tree" aria-multiselectable={selection ? true : undefined}>
				{sortedPaths.map((rel) => (
					<ScmChangeRow
						key={rel}
						rel={rel}
						xy={pathStatus[rel]?.xy ?? FALLBACK_XY[section]}
						section={section}
						actions={actions}
						selection={selection}
						depth={-1}
					/>
				))}
			</div>
		);
	}

	return (
		<div className="ref-scm-tree" ref={treeRef} role="tree" aria-multiselectable={selection ? true : undefined}>
			<ScmTreeNodes
				nodes={tree}
				section={section}
				pathStatus={pathStatus}
				actions={actions}
				collapsed={collapsed}
				onToggleDir={toggleDir}
				selection={selection}
				onDirMenu={(rel, e) => {
					e.preventDefault();
					e.stopPropagation();
					setDirMenu({ x: e.clientX, y: e.clientY, rel });
				}}
			/>
			{/* info 目录行右键菜单（暂存/取消/丢弃文件夹 + 复制路径/显示） */}
			{dirMenu ? <ScmContextMenu x={dirMenu.x} y={dirMenu.y} items={dirMenuItems} onClose={() => setDirMenu(null)} /> : null}
		</div>
	);
});
