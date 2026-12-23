/**
 * ScmGraphFiles — 展开提交的变更文件列表（目录树 / 平铺列表）。
 */

import { memo, useCallback, useMemo, useState } from 'react';
import { useI18n } from '../../../../i18n';
import { buildScmTree, sortScmPaths, type ScmTreeNode } from '../../../../utils/scmResourceTree';
import type { GraphFileChange } from './types';

type Props = {
	/** 提交 hash */
	hash: string;
	/** 变更文件列表 */
	files: readonly GraphFileChange[];
	/** 文件列表加载中 */
	loading: boolean;
	/** 视图模式（树 / 列表；缺省树） */
	mode?: 'tree' | 'list';
	/** 点击文件打开该提交内的差异 */
	onOpenFile(hash: string, rel: string): void;
};

/** 取路径文件名 */
function basename(rel: string): string {
	const norm = rel.replace(/\\/g, '/');
	return norm.split('/').pop() ?? rel;
}

/** 取路径父目录（无目录时返回空串） */
function dirnameOf(rel: string): string {
	const norm = rel.replace(/\\/g, '/');
	const index = norm.lastIndexOf('/');
	return index < 0 ? '' : norm.slice(0, index);
}

/** 状态字母 → 行内徽标修饰类 */
function statusClass(status: string): string {
	const key = status.trim().charAt(0).toUpperCase() || 'M';
	return `is-${key.toLowerCase()}`;
}

/** 单个文件行：文件名 +（列表模式的目录）+ 状态徽标 */
const FileRow = memo(function FileRow({
	rel,
	status,
	showDir,
	onOpen,
}: {
	rel: string;
	status: string;
	showDir: boolean;
	onOpen: (rel: string) => void;
}) {
	return (
		<button type="button" className="ref-scm-gv-file" title={rel} onClick={() => onOpen(rel)}>
			<span className="ref-scm-gv-file-name">{basename(rel)}</span>
			{showDir ? <span className="ref-scm-gv-file-dir">{dirnameOf(rel)}</span> : null}
			<span className={`ref-scm-gv-file-status ${statusClass(status)}`}>{status.trim().charAt(0) || '•'}</span>
		</button>
	);
});

/** 递归渲染目录树：目录行（可折叠）+ 文件行 */
const TreeNodes = memo(function TreeNodes({
	nodes,
	statusByRel,
	collapsed,
	onToggleDir,
	onOpen,
}: {
	nodes: readonly ScmTreeNode[];
	statusByRel: ReadonlyMap<string, string>;
	collapsed: ReadonlySet<string>;
	onToggleDir: (rel: string) => void;
	onOpen: (rel: string) => void;
}) {
	return (
		<>
			{nodes.map((node) => {
				if (!node.isDirectory) {
					return (
						<FileRow
							key={node.rel}
							rel={node.rel}
							status={statusByRel.get(node.rel) ?? ''}
							showDir={false}
							onOpen={onOpen}
						/>
					);
				}
				const open = !collapsed.has(node.rel);
				return (
					<div key={node.rel} className="ref-scm-gv-tree-dir">
						<button
							type="button"
							className="ref-scm-gv-dir"
							aria-expanded={open}
							title={node.rel}
							onClick={() => onToggleDir(node.rel)}
						>
							<span className="ref-scm-gv-dir-chev">{open ? '▾' : '▸'}</span>
							<span className="ref-scm-gv-dir-name">{node.name}</span>
						</button>
						{open ? (
							<div className="ref-scm-gv-tree-children">
								<TreeNodes
									nodes={node.children}
									statusByRel={statusByRel}
									collapsed={collapsed}
									onToggleDir={onToggleDir}
									onOpen={onOpen}
								/>
							</div>
						) : null}
					</div>
				);
			})}
		</>
	);
});

/** 提交变更文件列表 */
export const ScmGraphFiles = memo(function ScmGraphFiles({ hash, files, loading, mode = 'tree', onOpenFile }: Props) {
	const { t } = useI18n();
	// 文件路径 → 状态字母
	const statusByRel = useMemo(() => {
		const map = new Map<string, string>();
		for (const file of files) {
			map.set(file.rel, file.status);
		}
		return map;
	}, [files]);
	// 变更路径列表
	const paths = useMemo(() => files.map((file) => file.rel), [files]);
	// 树模式：压缩目录树
	const tree = useMemo(() => (mode === 'tree' ? buildScmTree(paths, true) : []), [mode, paths]);
	// 列表模式：按路径排序
	const sortedPaths = useMemo(
		() => (mode === 'list' ? sortScmPaths(paths, 'path', (rel) => statusByRel.get(rel) ?? '') : []),
		[mode, paths, statusByRel],
	);
	// 折叠目录集合
	const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());

	/** 点击文件：回传提交 hash 与路径 */
	const openFile = useCallback((rel: string) => onOpenFile(hash, rel), [hash, onOpenFile]);

	/** 切换目录展开 / 折叠 */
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

	if (loading) {
		return <div className="ref-scm-gv-detail-file">{t('common.loading')}</div>;
	}
	if (files.length === 0) {
		return <div className="ref-scm-gv-detail-file">{t('scm.noFiles')}</div>;
	}
	if (mode === 'list') {
		return (
			<div className="ref-scm-gv-files is-list">
				{sortedPaths.map((rel) => (
					<FileRow key={rel} rel={rel} status={statusByRel.get(rel) ?? ''} showDir onOpen={openFile} />
				))}
			</div>
		);
	}
	return (
		<div className="ref-scm-gv-files is-tree">
			<TreeNodes nodes={tree} statusByRel={statusByRel} collapsed={collapsed} onToggleDir={toggleDir} onOpen={openFile} />
		</div>
	);
});
