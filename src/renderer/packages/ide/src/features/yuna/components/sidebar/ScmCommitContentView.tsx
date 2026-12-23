import { memo, useCallback, useMemo, useState } from 'react';
import { FileTypeIcon } from '../../../../../../agent-chat/src/components/common/fileTypeIcons';
import { buildScmTree, sortScmPaths, type ScmTreeNode } from '../../../../../../agent-chat/src/utils/scmResourceTree';
import { ScmTreeIndent } from './ScmTreeIndent';
import { commitStatusBadgeClass } from './scmShared';
import type { ScmViewMode } from '../../../../../../agent-chat/src/hooks/useScmViewPrefs';

/** 提交变更文件条目（git:showCommit 返回形状） */
export interface CommitFileEntry {
	/** --name-status 单字母状态（A/M/D/R/C/T…） */
	status: string;
	/** 工作区相对路径 */
	rel: string;
	/** 重命名来源路径（仅 R/C 状态） */
	renamedFrom?: string;
}

/** 取路径文件名（/ 归一后的末段） */
function basename(rel: string): string {
	const norm = rel.replace(/\\/g, '/');
	return norm.split('/').pop() ?? rel;
}

/** 取路径父目录（/ 归一，无目录时返回空串） */
function dirnameOf(rel: string): string {
	const norm = rel.replace(/\\/g, '/');
	const idx = norm.lastIndexOf('/');
	return idx < 0 ? '' : norm.slice(0, idx);
}

type FileRowProps = {
	/** 工作区相对路径 */
	rel: string;
	/** 状态字母 */
	status: string;
	/** 是否展示目录次级文本（列表模式 true；树模式目录已由上级节点承载传 false） */
	showDir: boolean;
	/** 点击打开该提交内 hash^ ↔ hash 只读 Diff */
	onOpen: (rel: string) => void;
};

/** 提交内容文件行：图标 + 文件名（+目录）+ 状态徽章 */
const CommitFileRow = memo(function CommitFileRow({ rel, status, showDir, onOpen, depth = 0 }: FileRowProps & { depth?: number }) {
	const name = basename(rel);
	const dir = dirnameOf(rel);
	return (
		<button type="button" className="ref-scm-commit-row" onClick={() => onOpen(rel)} title={rel}>
			<ScmTreeIndent depth={depth} />
			<span className="ref-scm-tl-contents">
				<span className="ref-scm-commit-icon" aria-hidden>
					<FileTypeIcon fileName={name} isDirectory={false} />
				</span>
				<span className="ref-scm-commit-name">{name}</span>
				{showDir ? <span className="ref-scm-commit-dir">{dir}</span> : <span className="ref-scm-commit-dir" aria-hidden />}
				<span className={`ref-scm-badge ${commitStatusBadgeClass(status)}`}>{status.trim().charAt(0) || '•'}</span>
			</span>
		</button>
	);
});

/** 递归渲染提交内容目录树：目录行（chevron + 文件夹图标 + 名称，无操作）+ 文件行 */
const CommitTreeNodes = memo(function CommitTreeNodes({
	nodes,
	statusByRel,
	collapsed,
	onToggleDir,
	onOpen,
	depth = 0,
}: {
	nodes: ScmTreeNode[];
	statusByRel: Map<string, string>;
	collapsed: Set<string>;
	onToggleDir: (rel: string) => void;
	onOpen: (rel: string) => void;
	/** 当前树层级深度（0 = 顶层；每层缩进 8px） */
	depth?: number;
}) {
	return (
		<>
			{nodes.map((node) => {
				if (node.isDirectory) {
					const open = !collapsed.has(node.rel);
					return (
						<div key={node.rel} className="ref-scm-commit-tree-dir">
							<button
								type="button"
								className="ref-scm-commit-dir-row"
								aria-expanded={open}
								title={node.rel}
								onClick={() => onToggleDir(node.rel)}
							>
								<ScmTreeIndent depth={depth} twistie={<span className={`ref-search-group-chev ${open ? '' : 'is-collapsed'}`}>▸</span>} />
								<span className="ref-scm-tl-contents">
									<FileTypeIcon fileName={node.name} isDirectory />
									<span className="ref-scm-commit-dir-name">{node.name}</span>
								</span>
							</button>
							{open ? (
								<div className="ref-scm-commit-tree-children">
									<CommitTreeNodes
										nodes={node.children}
										statusByRel={statusByRel}
										collapsed={collapsed}
										onToggleDir={onToggleDir}
										onOpen={onOpen}
										depth={depth + 1}
									/>
								</div>
							) : null}
						</div>
					);
				}
				return (
					<CommitFileRow
						key={node.rel}
						rel={node.rel}
						status={statusByRel.get(node.rel) ?? ''}
						showDir={false}
						onOpen={onOpen}
						depth={depth}
					/>
				);
			})}
		</>
	);
});

type Props = {
	/** 该提交的变更文件列表 */
	files: readonly CommitFileEntry[];
	/** 视图模式（tree = 目录树；list = 平铺列表） */
	viewMode: ScmViewMode;
	/** 点击文件：打开该提交 hash^ ↔ hash 的只读内联 Diff */
	onOpenFile: (rel: string) => void;
	/** 列表模式排序键（缺省 path，与源码管理视图一致） */
	sortKey?: 'path' | 'name' | 'status';
};

/**
 * 提交内容视图：列表模式为平铺文件行（名称 + 路径 + 状态徽章），
 * 树模式为压缩目录树（目录节点 + 文件叶子，仅文件名）；对应 VS Code 历史视图的 List/Tree 双模式。
 */
export const ScmCommitContentView = memo(function ScmCommitContentView({ files, viewMode, onOpenFile, sortKey = 'path' }: Props) {
	// rel → 状态字母（行徽标数据源）
	const statusByRel = useMemo(() => {
		const map = new Map<string, string>();
		for (const file of files) {
			map.set(file.rel, file.status);
		}
		return map;
	}, [files]);
	// 变更路径列表（建树/排序输入）
	const paths = useMemo(() => files.map((file) => file.rel), [files]);
	// 树模式：压缩目录树（仅树模式消费，列表模式跳过建树开销）
	const tree = useMemo(() => (viewMode === 'tree' ? buildScmTree(paths, true) : []), [viewMode, paths]);
	// 列表模式：按排序键排序（状态标签作 status 排序键）
	const sortedPaths = useMemo(
		() => (viewMode === 'list' ? sortScmPaths(paths, sortKey, (rel) => statusByRel.get(rel) ?? '') : []),
		[viewMode, sortKey, paths, statusByRel],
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

	if (viewMode === 'list') {
		return (
			<div className="ref-scm-commit-content is-list">
				{sortedPaths.map((rel) => (
					<CommitFileRow key={rel} rel={rel} status={statusByRel.get(rel) ?? ''} showDir onOpen={onOpenFile} depth={-1} />
				))}
			</div>
		);
	}

	return (
		<div className="ref-scm-commit-content is-tree">
			<CommitTreeNodes nodes={tree} statusByRel={statusByRel} collapsed={collapsed} onToggleDir={toggleDir} onOpen={onOpenFile} />
		</div>
	);
});
