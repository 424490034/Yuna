import { memo, type MouseEvent as ReactMouseEvent } from 'react';
import { FileTypeIcon } from '../../../../../../agent-chat/src/components/common/fileTypeIcons';
import { ScmChangeRow, type ScmRowActions, type ScmRowSelection } from './ScmChangeRow';
import { ScmTreeIndent } from './ScmTreeIndent';
import { useI18n } from '../../../../../../agent-chat/src/i18n';
import type { GitPathStatusMap } from '../../../../../../agent-chat/src/explorer/types';
import type { ScmTreeNode } from '../../../../../../agent-chat/src/utils/scmResourceTree';

/** SCM 分区类型（含新增的未跟踪分区） */
export type ScmSection = 'staged' | 'unstaged' | 'conflict' | 'untracked';

/** 各分区缺失状态时的兜底 XY（徽标推导用） */
export const FALLBACK_XY: Record<ScmSection, string> = {
	staged: 'M.',
	unstaged: '?.M',
	conflict: 'UU',
	untracked: '??',
};

/** 递归渲染树节点：目录行（chevron + 文件夹图标 + 名称 + 脏标记点 + hover 批量操作）+ 文件行（ScmChangeRow） */
export const ScmTreeNodes = memo(function ScmTreeNodes({
	nodes,
	section,
	pathStatus,
	actions,
	collapsed,
	onToggleDir,
	selection,
	onDirMenu,
	depth = 0,
}: {
	nodes: ScmTreeNode[];
	section: ScmSection;
	pathStatus: GitPathStatusMap;
	actions: ScmRowActions;
	collapsed: Set<string>;
	onToggleDir: (rel: string) => void;
	selection?: ScmRowSelection;
	onDirMenu?: (rel: string, e: ReactMouseEvent) => void;
	/** 当前树层级深度（0 = 顶层；每层缩进 8px） */
	depth?: number;
}) {
	const { t } = useI18n();
	return (
		<>
			{nodes.map((node) => {
				if (node.isDirectory) {
					const open = !collapsed.has(node.rel);
					return (
						<div key={node.rel} className="ref-scm-tree-dir">
							<div
								role="treeitem"
								tabIndex={0}
								className="ref-scm-tree-dir-row"
								aria-expanded={open}
								title={node.rel}
								onClick={() => onToggleDir(node.rel)}
								onKeyDown={(e) => {
									if (e.key === 'Enter' || e.key === ' ') {
										e.preventDefault();
										onToggleDir(node.rel);
									}
								}}
								// info 目录行右键菜单（暂存/取消/丢弃文件夹 + 复制路径/显示）
								onContextMenu={(e) => onDirMenu?.(node.rel, e)}
							>
								<ScmTreeIndent depth={depth} twistie={<span className={`ref-search-group-chev ${open ? '' : 'is-collapsed'}`}>▸</span>} />
								<span className="ref-scm-tl-contents">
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
									{/* info 脏目录标记：含变更的目录行尾圆点（目录装饰语义） */}
									<span className="ref-scm-tree-dir-dot" aria-hidden />
								</span>
							</div>
							{open ? (
								<div className="ref-scm-tree-children">
									<ScmTreeNodes
										nodes={node.children}
										section={section}
										pathStatus={pathStatus}
										actions={actions}
										collapsed={collapsed}
										onToggleDir={onToggleDir}
										selection={selection}
										onDirMenu={onDirMenu}
										depth={depth + 1}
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
						selection={selection}
						depth={depth}
					/>
				);
			})}
		</>
	);
});
