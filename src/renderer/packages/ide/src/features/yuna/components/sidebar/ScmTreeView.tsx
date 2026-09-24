import { memo, useCallback, useMemo, useState } from 'react';
import { FileTypeIcon } from '../common/fileTypeIcons';
import { ScmChangeRow, type ScmRowActions } from './ScmChangeRow';
import type { GitPathStatusMap } from './WorkspaceExplorer';
import { buildScmTree, type ScmTreeNode } from '../../utils/scmResourceTree';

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
};

/** 递归渲染树节点：目录行（chevron + 文件夹图标 + 名称 + 计数）+ 文件行（ScmChangeRow） */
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
								<span className="ref-scm-tree-dir-count">{node.children.length}</span>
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
					/>
				);
			})}
		</>
	);
});

/**
 * SCM 分区文件夹树视图：目录行可折叠/展开、单子目录链自动压缩，
 * 叶子文件复用 ScmChangeRow 保持行操作/右键菜单能力。
 */
export const ScmTreeView = memo(function ScmTreeView({ paths, pathStatus, section, actions }: Props) {
	// 构建压缩后的文件夹树（路径变化时重建）
	const tree = useMemo(() => buildScmTree(paths, true), [paths]);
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
