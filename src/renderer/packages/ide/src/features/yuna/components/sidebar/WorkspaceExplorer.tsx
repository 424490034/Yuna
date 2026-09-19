import {
	Fragment,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	type ReactNode,
} from 'react';
import { Input, Modal } from 'antd';
import type { InputRef } from 'antd';
import { FileTypeIcon } from '../common/fileTypeIcons';
import { useI18n } from '../../i18n';

export type GitPathStatusMap = Record<string, { xy: string; label: string }>;

type DirEntry = { name: string; isDirectory: boolean; rel: string };

/** 单目录列表数据（entries + 主进程 listDir 截断标记） */
type DirListData = { entries: DirEntry[]; truncated: boolean; total: number };

type YunaShell = NonNullable<Window['yunaShell']>;

/** 资源管理器右键菜单对应的主进程 / 应用层能力（由 App 注入） */
export type WorkspaceExplorerActions = {
	openToSide: (rel: string) => void;
	openInBrowser: (rel: string) => void;
	openWithDefault: (rel: string) => void;
	revealInOs: (rel: string) => void;
	/** 传入作为 PTY 工作目录的相对路径（文件则为所在目录）；rootKey 由树实例透传，参考根解析为该根下绝对路径 */
	openInTerminal: (cwdRel: string, rootKey?: string) => void;
	copyAbsolutePath: (rel: string) => void;
	copyRelativePath: (rel: string) => void;
	copyFileName: (rel: string) => void;
	addToChat: (rel: string) => void;
	addToNewChat: (rel: string) => void;
	/** 重命名条目：nextName 为已 trim 的新名称，成功返回 true（失败经错误提示反馈后保留弹窗可重试） */
	rename: (rel: string, isDirectory: boolean, nextName: string) => Promise<boolean>;
	/** 删除条目：成功返回 true（失败经错误提示反馈后保留弹窗可重试） */
	delete: (rel: string, isDirectory: boolean) => Promise<boolean>;
	/** 在外部编辑器中打开（参考树提供；主树动作集未提供时不渲染对应菜单项） */
	openInExternalEditor?: (rel: string, rootKey?: string) => void | Promise<void>;
};

/** 只读动作子集（参考项目树）：仅提供部分动作时右键菜单按存在性渲染（缺省动作不出现） */
export type WorkspaceExplorerReadonlyActions = Partial<WorkspaceExplorerActions>;

/** 重命名弹窗目标（rel + 目录标记 + 初始名称） */
type RenameModalTarget = { rel: string; isDir: boolean; initial: string };

/** 删除确认弹窗目标（rel + 目录标记） */
type DeleteModalTarget = { rel: string; isDir: boolean };

type CtxMenuState = { x: number; y: number; ent: DirEntry };

function IconChevronTree({ open }: { open: boolean }) {
	return (
		<svg
			className={`ref-explorer-chevron-svg ${open ? 'is-open' : ''}`}
			width="12"
			height="12"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2"
			aria-hidden
		>
			<path d="M9 18l6-6-6-6" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

function dirContainsStatus(dirRel: string, statusPaths: string[]): boolean {
	if (!statusPaths.length) {
		return false;
	}
	if (!dirRel) {
		return statusPaths.length > 0;
	}
	const prefix = `${dirRel}/`;
	return statusPaths.some((p) => p === dirRel || p.startsWith(prefix));
}

function fileStatusClass(label: string): string {
	const k = label.toLowerCase();
	if (k === 'u') {
		return 'ref-explorer-name--git-u';
	}
	if (k === 'm') {
		return 'ref-explorer-name--git-m';
	}
	if (k === 'a') {
		return 'ref-explorer-name--git-a';
	}
	if (k === 'd') {
		return 'ref-explorer-name--git-d';
	}
	if (k === 'i') {
		return 'ref-explorer-name--git-i';
	}
	return 'ref-explorer-name--git-other';
}

function badgeVariant(label: string): string {
	const k = label.toLowerCase();
	if (k === 'u' || k === 'm' || k === 'a' || k === 'd' || k === 'i' || k === 'r' || k === 'c' || k === 't') {
		return k;
	}
	return 'misc';
}

function badgeClass(label: string): string {
	return `ref-explorer-badge ref-explorer-badge--${badgeVariant(label)}`;
}

function terminalCwdRelForEntry(ent: DirEntry): string {
	if (ent.isDirectory) {
		return ent.rel;
	}
	const norm = ent.rel.replace(/\\/g, '/');
	const i = norm.lastIndexOf('/');
	return i <= 0 ? '' : norm.slice(0, i);
}

function fileExtLower(name: string): string {
	const dot = name.lastIndexOf('.');
	return dot >= 0 ? name.slice(dot).toLowerCase() : '';
}

type Props = {
	shell: YunaShell;
	pathStatus: GitPathStatusMap;
	selectedRel: string;
	treeEpoch: number;
	onOpenFile: (relPath: string) => void;
	directoryIconMode?: 'all' | 'hidden';
	indentBase?: number;
	indentStep?: number;
	/** 右键菜单；未传则不显示上下文菜单。传只读子集（Partial）时菜单仅渲染出现的动作 */
	explorerActions?: WorkspaceExplorerActions | WorkspaceExplorerReadonlyActions | null;
	/** 所属 folder 键；缺省主项目，参考项目实例携带其 rootKey（fs:listDir 按 rootKey 解析） */
	rootKey?: string;
	/** folder 失联（exists=false）：渲染灰态提示且不发起 fs:listDir 请求 */
	folderMissing?: boolean;
};

function CtxMenuDivider() {
	return <div className="ref-explorer-ctx-divider" role="separator" />;
}

export function WorkspaceExplorer({
	shell,
	pathStatus,
	selectedRel,
	treeEpoch,
	onOpenFile,
	directoryIconMode = 'all',
	indentBase = 10,
	indentStep = 14,
	explorerActions: actions,
	rootKey,
	folderMissing = false,
}: Props) {
	const { t } = useI18n();
	const [expanded, setExpanded] = useState<Set<string>>(() => new Set(['']));
	const [cache, setCache] = useState<Record<string, DirListData>>({});
	const [loading, setLoading] = useState<Set<string>>(() => new Set());
	const [menu, setMenu] = useState<CtxMenuState | null>(null);
	const menuRef = useRef<HTMLDivElement>(null);
	// 右键菜单钳制后的位置（按菜单实际尺寸收进视口，未测量前为 null 表示隐藏等待）
	const [menuPos, setMenuPos] = useState<{ left: number; top: number; maxHeight: number } | null>(null);
	// 重命名弹窗目标：null 表示弹窗隐藏
	const [renameTarget, setRenameTarget] = useState<RenameModalTarget | null>(null);
	// 重命名输入值（受控）
	const [renameValue, setRenameValue] = useState('');
	// 重命名请求进行中：确定按钮 loading 且防重复提交
	const [renameBusy, setRenameBusy] = useState(false);
	// 删除确认弹窗目标：null 表示弹窗隐藏
	const [deleteTarget, setDeleteTarget] = useState<DeleteModalTarget | null>(null);
	// 删除请求进行中：确定按钮 loading 且防重复提交
	const [deleteBusy, setDeleteBusy] = useState(false);
	// 重命名输入框引用：弹窗打开后聚焦并全选预填名称
	const renameInputRef = useRef<InputRef>(null);
	const expandedRef = useRef(expanded);
	expandedRef.current = expanded;

	const statusPaths = useMemo(() => Object.keys(pathStatus), [pathStatus]);

	const loadDir = useCallback(
		async (rel: string) => {
			// info 失联 folder 不发起 fs:listDir 请求（磁盘不可达，避免无效 IPC 与错误态）
			if (folderMissing) {
				return;
			}
			setLoading((s) => new Set(s).add(rel));
			try {
				const r = (await shell.invoke(
					'fs:listDir',
					rel,
					rootKey ? { rootKey } : undefined
				)) as
					| { ok: true; entries: DirEntry[]; truncated?: boolean; total?: number }
					| { ok: false; error?: string };
				if (r.ok) {
					// info 透传主进程截断标记（旧主进程/开发 mock 无该字段时视为未截断）
					setCache((c) => ({
						...c,
						[rel]: { entries: r.entries, truncated: r.truncated === true, total: r.total ?? r.entries.length },
					}));
				} else {
					setCache((c) => ({ ...c, [rel]: { entries: [], truncated: false, total: 0 } }));
				}
			} finally {
				setLoading((s) => {
					const n = new Set(s);
					n.delete(rel);
					return n;
				});
			}
		},
		[shell, rootKey, folderMissing]
	);

	useEffect(() => {
		setCache({});
		setExpanded(new Set(['']));
		if (folderMissing) {
			return;
		}
		void loadDir('');
	}, [shell, loadDir, folderMissing]);

	useEffect(() => {
		if (folderMissing) {
			return;
		}
		const dirs = [...new Set(['', ...Array.from(expandedRef.current)])];
		void Promise.all(dirs.map((d) => loadDir(d)));
	}, [treeEpoch, loadDir, folderMissing]);

	useEffect(() => {
		if (!menu) {
			return;
		}
		const onClose = (e: MouseEvent) => {
			if (menuRef.current?.contains(e.target as Node)) {
				return;
			}
			setMenu(null);
		};
		const onScroll = () => setMenu(null);
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				setMenu(null);
			}
		};
		window.addEventListener('mousedown', onClose, true);
		window.addEventListener('scroll', onScroll, true);
		window.addEventListener('keydown', onKey);
		return () => {
			window.removeEventListener('mousedown', onClose, true);
			window.removeEventListener('scroll', onScroll, true);
			window.removeEventListener('keydown', onKey);
		};
	}, [menu]);

	// 菜单弹出后按实际尺寸钳制在视口内：右侧/底部贴边时向内收，超高时交给 CSS max-height 滚动
	useLayoutEffect(() => {
		if (!menu || !menuRef.current || typeof window === 'undefined') {
			setMenuPos(null);
			return;
		}
		const el = menuRef.current;
		const margin = 8;
		setMenuPos({
			left: Math.max(margin, Math.min(menu.x, window.innerWidth - el.offsetWidth - margin)),
			top: Math.max(margin, Math.min(menu.y, window.innerHeight - el.offsetHeight - margin)),
			maxHeight: Math.max(160, window.innerHeight - margin * 2),
		});
	}, [menu]);

	const toggleDir = (rel: string) => {
		setExpanded((prev) => {
			const n = new Set(prev);
			if (n.has(rel)) {
				n.delete(rel);
			} else {
				n.add(rel);
				if (!cache[rel]) {
					void loadDir(rel);
				}
			}
			return n;
		});
	};

	const runMenu = useCallback((fn: () => void) => {
		setMenu(null);
		fn();
	}, []);

	// 打开重命名弹窗：预填当前名称
	const openRenameModal = useCallback((rel: string, isDir: boolean, initial: string) => {
		setRenameValue(initial);
		setRenameTarget({ rel, isDir, initial });
	}, []);

	// 关闭重命名弹窗并复位 loading
	const closeRenameModal = useCallback(() => {
		setRenameTarget(null);
		setRenameBusy(false);
	}, []);

	// 确认重命名：空值或未变化直接关闭；请求期间确定按钮保持 loading，失败时保留弹窗等待重试
	const confirmRename = useCallback(async () => {
		const target = renameTarget;
		const renameAct = actions?.rename;
		if (!target || renameBusy || !renameAct) {
			return;
		}
		const next = renameValue.trim();
		if (next === '' || next === target.initial) {
			closeRenameModal();
			return;
		}
		setRenameBusy(true);
		try {
			const ok = await renameAct(target.rel, target.isDir, next);
			if (ok) {
				closeRenameModal();
			}
		} finally {
			setRenameBusy(false);
		}
	}, [actions, renameTarget, renameBusy, renameValue, closeRenameModal]);

	// 关闭删除确认弹窗并复位 loading
	const closeDeleteModal = useCallback(() => {
		setDeleteTarget(null);
		setDeleteBusy(false);
	}, []);

	// 确认删除：请求期间确定按钮保持 loading，失败时保留弹窗等待重试
	const confirmDelete = useCallback(async () => {
		const target = deleteTarget;
		const deleteAct = actions?.delete;
		if (!target || deleteBusy || !deleteAct) {
			return;
		}
		setDeleteBusy(true);
		try {
			const ok = await deleteAct(target.rel, target.isDir);
			if (ok) {
				closeDeleteModal();
			}
		} finally {
			setDeleteBusy(false);
		}
	}, [actions, deleteTarget, deleteBusy, closeDeleteModal]);

	// 重命名弹窗打开后聚焦输入框并全选预填名称（等价旧原生 prompt 的全选体验）
	useEffect(() => {
		if (!renameTarget) {
			return undefined;
		}
		const timer = window.setTimeout(() => {
			renameInputRef.current?.focus({ cursor: 'all' });
		}, 0);
		return () => window.clearTimeout(timer);
	}, [renameTarget]);

	const renderDir = (parentRel: string, depth: number): ReactNode => {
		const data = cache[parentRel];
		const entries = data?.entries;
		if (entries === undefined) {
			return loading.has(parentRel) ? (
				<div className="ref-explorer-loading" style={{ paddingLeft: 12 + depth * 14 }}>
					{t('explorer.loading')}
				</div>
			) : null;
		}
		if (entries.length === 0 && parentRel === '' && !loading.has('')) {
			return <div className="ref-explorer-empty">{t('explorer.empty')}</div>;
		}
		const rows = entries.map((ent) => {
			const st = pathStatus[ent.rel];
			const label = st?.label;
			const isOpen = expanded.has(ent.rel);
			const nestedDirty = ent.isDirectory && dirContainsStatus(ent.rel, statusPaths);
			const rowClass = [
				'ref-explorer-row',
				ent.isDirectory ? 'ref-explorer-row--dir' : 'ref-explorer-row--file',
				selectedRel === ent.rel ? 'is-selected' : '',
				ent.isDirectory && nestedDirty ? 'ref-explorer-row--nested-dirty' : '',
			]
				.filter(Boolean)
				.join(' ');

			return (
				<Fragment key={ent.rel}>
					<div
						className={rowClass}
						style={{ paddingLeft: indentBase + depth * indentStep }}
						role="treeitem"
						aria-expanded={ent.isDirectory ? isOpen : undefined}
						onContextMenu={
							actions
								? (e) => {
										e.preventDefault();
										e.stopPropagation();
										setMenuPos(null);
										setMenu({ x: e.clientX, y: e.clientY, ent });
									}
								: undefined
						}
					>
						<span className="ref-explorer-chevron-cell">
							{ent.isDirectory ? (
								<button
									type="button"
									className="ref-explorer-chevron-btn"
									aria-label={isOpen ? t('explorer.collapseDir') : t('explorer.expandDir')}
									onClick={(e) => {
										e.stopPropagation();
										toggleDir(ent.rel);
									}}
								>
									<IconChevronTree open={isOpen} />
								</button>
							) : null}
						</span>
						<span
							className={`ref-explorer-icon-cell ${
								ent.isDirectory && directoryIconMode === 'hidden' ? 'is-folder-hidden' : ''
							}`}
							aria-hidden
						>
							{ent.isDirectory && directoryIconMode === 'hidden' ? (
								<span className="ref-explorer-icon-cell-spacer" />
							) : (
								<FileTypeIcon fileName={ent.name} isDirectory={ent.isDirectory} />
							)}
						</span>
						<button
							type="button"
							className={`ref-explorer-label ${!ent.isDirectory && label ? fileStatusClass(label) : ''} ${ent.isDirectory && !label && nestedDirty ? 'ref-explorer-name--dim-dirty' : ''}`}
							onClick={() => {
								if (ent.isDirectory) {
									toggleDir(ent.rel);
								} else {
									onOpenFile(ent.rel);
								}
							}}
						>
							{ent.name}
						</button>
						{label && !ent.isDirectory ? <span className={badgeClass(label)}>{label}</span> : null}
					</div>
					{ent.isDirectory && isOpen ? renderDir(ent.rel, depth + 1) : null}
				</Fragment>
			);
		});
		// info 目录条目超限截断提示（引导用搜索定位）
		return (
			<>
				{rows}
				{data?.truncated ? (
					<div
						className="ref-explorer-truncated-hint"
						style={{ paddingLeft: indentBase + depth * indentStep }}
					>
						{t('explorer.dirTruncated', { total: String(data.total) })}
					</div>
				) : null}
			</>
		);
	};

	const menuEnt = menu?.ent;
	const menuCanBrowser = menuEnt
		? !menuEnt.isDirectory && ['.html', '.htm', '.svg'].includes(fileExtLower(menuEnt.name))
		: false;
	// info 菜单按动作存在性渲染：完整动作集（主项目树）与只读子集（参考项目树）共用同一菜单模板
	const actOpenToSide = actions?.openToSide;
	const actOpenInBrowser = actions?.openInBrowser;
	const actOpenWithDefault = actions?.openWithDefault;
	const actRevealInOs = actions?.revealInOs;
	const actOpenInTerminal = actions?.openInTerminal;
	const actOpenInExternalEditor = actions?.openInExternalEditor;
	const actAddToChat = actions?.addToChat;
	const actAddToNewChat = actions?.addToNewChat;
	const actCopyFileName = actions?.copyFileName;
	const actCopyAbsolutePath = actions?.copyAbsolutePath;
	const actCopyRelativePath = actions?.copyRelativePath;
	const actRename = actions?.rename;
	const actDelete = actions?.delete;
	// info 装饰性禁用项（共享/比较/时间线/剪切）仅在完整动作集下渲染，参考树最小菜单不出现
	const isFullMenu = typeof actRename === 'function';
	const hasOpenGroup = Boolean(
		actOpenToSide || actOpenInBrowser || actOpenWithDefault || actRevealInOs || actOpenInTerminal || actOpenInExternalEditor
	);
	const hasChatGroup = Boolean(actAddToChat || actAddToNewChat || isFullMenu);
	const hasCopyGroup = Boolean(actCopyFileName || actCopyAbsolutePath || actCopyRelativePath || isFullMenu);
	const hasEditGroup = Boolean(actRename || actDelete);
	const hasDecorGroup = isFullMenu;
	const treeRenderStartedAt = import.meta.env.DEV ? performance.now() : 0;
	const treeNodes = renderDir('', 0);
	if (import.meta.env.DEV) {
		const elapsed = performance.now() - treeRenderStartedAt;
		if (elapsed > 10) {
			// eslint-disable-next-line no-console
			console.log(
				`[perf] WorkspaceExplorer render: ${elapsed.toFixed(1)}ms, expanded=${expanded.size}, cachedDirs=${Object.keys(cache).length}, statusPaths=${statusPaths.length}`
			);
		}
	}

	return (
		<div className="ref-explorer-tree-wrap">
			{/* info 失联 folder：灰态提示替代文件树（不发起任何 fs 请求） */}
			{folderMissing ? (
				<div className="ref-explorer-tree" role="tree">
					<div className="ref-explorer-empty is-missing">{t('app.folderMissingHint')}</div>
				</div>
			) : (
				<div className="ref-explorer-tree" role="tree">
					{treeNodes}
				</div>
			)}
			{menu && actions && menuEnt ? (
				<div
					ref={menuRef}
					className="ref-explorer-ctx-menu"
					role="menu"
					style={{
						left: menuPos?.left ?? menu.x,
						top: menuPos?.top ?? menu.y,
						maxHeight: menuPos?.maxHeight,
						// 未完成测量前先隐藏，避免按原始坐标闪现后再跳动
						visibility: menuPos ? 'visible' : 'hidden',
					}}
					onMouseDown={(e) => e.stopPropagation()}
				>
					{!menuEnt.isDirectory && actOpenToSide ? (
						<button
							type="button"
							role="menuitem"
							className="ref-explorer-ctx-item"
							onClick={() => runMenu(() => actOpenToSide(menuEnt.rel))}
						>
							{t('explorer.ctx.openToSide')}
						</button>
					) : null}
					{!menuEnt.isDirectory && actOpenInBrowser ? (
						<button
							type="button"
							role="menuitem"
							className={`ref-explorer-ctx-item ${!menuCanBrowser ? 'is-disabled' : ''}`}
							disabled={!menuCanBrowser}
							onClick={() =>
								menuCanBrowser ? runMenu(() => actOpenInBrowser(menuEnt.rel)) : undefined
							}
						>
							{t('explorer.ctx.openInBrowser')}
						</button>
					) : null}
					{!menuEnt.isDirectory && actOpenWithDefault ? (
						<button
							type="button"
							role="menuitem"
							className="ref-explorer-ctx-item"
							onClick={() => runMenu(() => actOpenWithDefault(menuEnt.rel))}
						>
							{t('explorer.ctx.openWith')}
						</button>
					) : null}
					{actRevealInOs ? (
						<button
							type="button"
							role="menuitem"
							className="ref-explorer-ctx-item"
							onClick={() => runMenu(() => actRevealInOs(menuEnt.rel))}
						>
							{t('explorer.ctx.revealInExplorer')}
						</button>
					) : null}
					{actOpenInTerminal ? (
						<button
							type="button"
							role="menuitem"
							className="ref-explorer-ctx-item"
							onClick={() =>
								runMenu(() => actOpenInTerminal(terminalCwdRelForEntry(menuEnt), rootKey))
							}
						>
							{t('explorer.ctx.openInTerminal')}
						</button>
					) : null}
					{actOpenInExternalEditor ? (
						<button
							type="button"
							role="menuitem"
							className="ref-explorer-ctx-item"
							onClick={() => runMenu(() => actOpenInExternalEditor(menuEnt.rel, rootKey))}
						>
							{t('explorer.ctx.openInExternalEditor')}
						</button>
					) : null}
					{hasOpenGroup && (hasDecorGroup || hasChatGroup || hasCopyGroup || hasEditGroup) ? (
						<CtxMenuDivider />
					) : null}
					{hasDecorGroup ? (
						<>
							<div className="ref-explorer-ctx-item is-disabled" role="menuitem" aria-disabled>
								{t('explorer.ctx.share')}
							</div>
							<div className="ref-explorer-ctx-item is-disabled" role="menuitem" aria-disabled>
								{t('explorer.ctx.selectForCompare')}
							</div>
						</>
					) : null}
					{hasDecorGroup && hasChatGroup ? <CtxMenuDivider /> : null}
					{!menuEnt.isDirectory && actAddToChat ? (
						<button
							type="button"
							role="menuitem"
							className="ref-explorer-ctx-item"
							onClick={() => runMenu(() => actAddToChat(menuEnt.rel))}
						>
							{t('explorer.ctx.addToChat')}
						</button>
					) : null}
					{!menuEnt.isDirectory && actAddToNewChat ? (
						<button
							type="button"
							role="menuitem"
							className="ref-explorer-ctx-item"
							onClick={() => runMenu(() => actAddToNewChat(menuEnt.rel))}
						>
							{t('explorer.ctx.addToNewChat')}
						</button>
					) : null}
					{isFullMenu ? (
						<div className="ref-explorer-ctx-item is-disabled" role="menuitem" aria-disabled>
							{t('explorer.ctx.openTimeline')}
						</div>
					) : null}
					{hasChatGroup && hasCopyGroup ? <CtxMenuDivider /> : null}
					{isFullMenu ? (
						<div className="ref-explorer-ctx-item is-disabled" role="menuitem" aria-disabled>
							{t('explorer.ctx.cut')}
						</div>
					) : null}
					{actCopyFileName ? (
						<button
							type="button"
							role="menuitem"
							className="ref-explorer-ctx-item"
							onClick={() => runMenu(() => actCopyFileName(menuEnt.rel))}
						>
							{t('explorer.ctx.copy')}
						</button>
					) : null}
					{actCopyAbsolutePath ? (
						<button
							type="button"
							role="menuitem"
							className="ref-explorer-ctx-item"
							onClick={() => runMenu(() => actCopyAbsolutePath(menuEnt.rel))}
						>
							{t('explorer.ctx.copyPath')}
						</button>
					) : null}
					{actCopyRelativePath ? (
						<button
							type="button"
							role="menuitem"
							className="ref-explorer-ctx-item"
							onClick={() => runMenu(() => actCopyRelativePath(menuEnt.rel))}
						>
							{t('explorer.ctx.copyRelPath')}
						</button>
					) : null}
					{hasCopyGroup && hasEditGroup ? <CtxMenuDivider /> : null}
					{actRename ? (
						<button
							type="button"
							role="menuitem"
							className="ref-explorer-ctx-item"
							onClick={() => runMenu(() => openRenameModal(menuEnt.rel, menuEnt.isDirectory, menuEnt.name))}
						>
							{t('explorer.ctx.rename')}
						</button>
					) : null}
					{actDelete ? (
						<button
							type="button"
							role="menuitem"
							className="ref-explorer-ctx-item ref-explorer-ctx-item--danger"
							onClick={() => runMenu(() => setDeleteTarget({ rel: menuEnt.rel, isDir: menuEnt.isDirectory }))}
						>
							{t('explorer.ctx.delete')}
						</button>
					) : null}
				</div>
			) : null}
			{/* 重命名弹窗：getContainer=false 内联渲染在当前窗口组件树内，等价挂载到当前窗口容器 */}
			<Modal
				open={renameTarget != null}
				title={t('explorer.renameModalTitle')}
				okText={t('common.rename')}
				cancelText={t('common.cancel')}
				confirmLoading={renameBusy}
				getContainer={false}
				zIndex={12000}
				destroyOnHidden
				onOk={() => void confirmRename()}
				onCancel={closeRenameModal}
			>
				<Input
					ref={renameInputRef}
					value={renameValue}
					placeholder={t('explorer.renamePlaceholder')}
					onChange={(e) => setRenameValue(e.target.value)}
					onPressEnter={() => void confirmRename()}
				/>
			</Modal>
			{/* 删除确认弹窗：getContainer=false 内联渲染在当前窗口组件树内，确定按钮危险样式 */}
			<Modal
				open={deleteTarget != null}
				title={t('explorer.deleteModalTitle')}
				okText={t('common.delete')}
				cancelText={t('common.cancel')}
				okButtonProps={{ danger: true }}
				confirmLoading={deleteBusy}
				getContainer={false}
				zIndex={12000}
				onOk={() => void confirmDelete()}
				onCancel={closeDeleteModal}
			>
				<p>{deleteTarget ? t(deleteTarget.isDir ? 'explorer.deleteConfirmDir' : 'explorer.deleteConfirmFile') : ''}</p>
			</Modal>
		</div>
	);
}
