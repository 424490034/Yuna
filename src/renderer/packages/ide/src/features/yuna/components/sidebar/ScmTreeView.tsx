import { memo, useCallback, useMemo, useState } from 'react';
import { FileTypeIcon } from '../common/fileTypeIcons';
import { ScmChangeRow, type ScmRowActions } from './ScmChangeRow';
import { useI18n } from '../../i18n';
import type { GitPathStatusMap } from '../../explorer/types';
import { buildScmTree, sortScmPaths, type ScmPathSortKey, type ScmTreeNode } from '../../utils/scmResourceTree';
import type { ScmViewMode } from '../../hooks/useScmViewPrefs';

/** SCM 分区类型（含新增的未跟踪分区） */
export type ScmSection = 'staged' | 'unstaged' | 'conflict' | 'untracked';

/** 各分区缺失状态时的兜底 XY（徽标推导用） */
const FALLBACK_XY: Record<ScmSection, string> = {
	staged: 'M.',
	unstaged: '?.M',
	conflict: 'UU',
	untracked: '??',
};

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
};

/** 递归渲染树节点：目录行（chevron + 文件夹图标 + 名称 + 脏标记点 + hover 批量操作）+ 文件行（ScmChangeRow） */
const ScmTreeNodes = memo(function ScmTreeNodes({
	nodes,
	section,
	pathStatus,
	actions,
	collapsed,
	onToggleDir,
}: {
	nodes: ScmTreeNode[];
	section: ScmSection;
	pathStatus: GitPathStatusMap;
	actions: ScmRowActions;
	collapsed: Set<string>;
	onToggleDir: (rel: string) => void;
}) {
	const { t } = useI18n();
	return (
		<>
			{nodes.map((node) => {
				if (node.isDirectory) {
					const open = !collapsed.has(node.rel);
					return (
						<div key={node.rel} className="ref-scm-tree-dir">
							<button
								type="button"
								className="ref-scm-tree-dir-row"
								aria-expanded={open}
								title={node.rel}
								onClick={() => onToggleDir(node.rel)}
							>
								<span className={`ref-search-group-chev ${open ? '' : 'is-collapsed'}`}>▸</span>
								<FileTypeIcon fileName={node.name} isDirectory />
								<span className="ref-scm-tree-dir-name">{node.name}</span>
								{/* info 目录行内联批量操作（hover/focus 显示，作用域为目录下全部变更；按分区裁剪） */}
								{section === 'staged' ? (
									<button
										type="button"
										className="ref-scm-inline-btn"
										title={t('scm.ctx.unstage')}
										onClick={(e) => {
											e.stopPropagation();
											actions.unstage(node.rel);
										}}
									>
										−
									</button>
								) : null}
								{section !== 'staged' && section !== 'conflict' ? (
									<button
										type="button"
										className="ref-scm-inline-btn"
										title={t('scm.ctx.stage')}
										onClick={(e) => {
											e.stopPropagation();
											actions.stage(node.rel);
										}}
									>
										+
									</button>
								) : null}
								{(() => {
									// info 丢弃按钮：需组组件装配 discardFolder（回调闭包内无法收窄可选方法，提前取值）
									const discardFolder = actions.discardFolder;
									if (section === 'staged' || section === 'conflict' || !discardFolder) {
										return null;
									}
									return (
										<button
											type="button"
											className="ref-scm-inline-btn ref-scm-inline-btn--danger"
											title={t('scm.ctx.discard')}
											onClick={(e) => {
												e.stopPropagation();
												discardFolder(node.rel);
											}}
										>
											↺
										</button>
									);
								})()}
								{/* info 脏目录标记：含变更的目录行尾圆点（同源码管理视图目录装饰） */}
								<span className="ref-scm-tree-dir-dot" aria-hidden />
							</button>
							{open ? (
								<div className="ref-scm-tree-children">
									<ScmTreeNodes
										nodes={node.children}
										section={section}
										pathStatus={pathStatus}
										actions={actions}
										collapsed={collapsed}
										onToggleDir={onToggleDir}
									/>
								</div>
							) : null}
						</div>
					);
				}
				return (
					<ScmChangeRow
						key={node.rel}
						rel={node.rel}
						xy={pathStatus[node.rel]?.xy ?? FALLBACK_XY[section]}
						section={section}
						actions={actions}
						showDir={false}
					/>
				);
			})}
		</>
	);
});

/**
 * SCM 分区分组视图：树模式为可折叠文件夹树（单子目录链压缩），
 * 列表模式为按所选键排序的平铺文件列表；叶子文件复用 ScmChangeRow 保持行操作/右键菜单能力。
 */
export const ScmTreeView = memo(function ScmTreeView({ paths, pathStatus, section, actions, viewMode = 'tree', sortKey = 'path' }: Props) {
	// 构建压缩后的文件夹树（路径变化时重建；仅树模式消费，列表模式跳过建树开销）
	const tree = useMemo(() => (viewMode === 'tree' ? buildScmTree(paths, true) : []), [viewMode, paths]);
	// 列表模式排序结果（状态标签作 status 排序键，与行徽标同源）
	const sortedPaths = useMemo(
		() => (viewMode === 'list' ? sortScmPaths(paths, sortKey, (rel) => pathStatus[rel]?.label ?? '') : []),
		[viewMode, sortKey, paths, pathStatus],
	);
	// 目录折叠态（key = 目录完整相对路径）
	const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());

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

	// 列表模式：平铺渲染排序后的变更行
	if (viewMode === 'list') {
		return (
			<div className="ref-scm-tree ref-scm-tree--list">
				{sortedPaths.map((rel) => (
					<ScmChangeRow
						key={rel}
						rel={rel}
						xy={pathStatus[rel]?.xy ?? FALLBACK_XY[section]}
						section={section}
						actions={actions}
					/>
				))}
			</div>
		);
	}

	return (
		<div className="ref-scm-tree">
			<ScmTreeNodes
				nodes={tree}
				section={section}
				pathStatus={pathStatus}
				actions={actions}
				collapsed={collapsed}
				onToggleDir={toggleDir}
			/>
		</div>
	);
});
