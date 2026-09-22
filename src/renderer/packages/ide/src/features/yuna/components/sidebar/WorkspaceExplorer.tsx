import {
	Fragment,
	forwardRef,
	useCallback,
	useEffect,
	useImperativeHandle,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	type ReactNode,
} from 'react';
import { FileTypeIcon } from '../common/fileTypeIcons';
import { EditorThemeModal } from '../common/editorThemeModal.styles';
import { useI18n } from '../../i18n';
import { useExplorerInteraction } from '../../hooks/useExplorerInteraction';
import { ExplorerInlineInput } from './ExplorerInlineInput';
import { ExplorerContextMenu, type ExplorerMenuState } from './ExplorerContextMenu';
import type {
	DirEntry,
	DirListData,
	ExplorerClipboardState,
	WorkspaceExplorerActions,
	WorkspaceExplorerHandle,
} from './explorerTypes';

/** 单行 git 状态色（由 label 映射类名） */
export type GitPathStatusMap = Record<string, { xy: string; label: string }>;

/** 共享类型 re-export（历史引用路径兼容：GitPathStatusMap 等自本组件导出） */
export type {
	WorkspaceExplorerActions,
	WorkspaceExplorerHandle,
	ExplorerClipboardState,
	ExplorerFindScope,
	ExplorerClipboardItem,
	DirEntry,
} from './explorerTypes';

type YunaShell = NonNullable<Window['yunaShell']>;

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
	/** 右键动作集（主树与参考树传入等价完整动作集，菜单操作项一致） */
	explorerActions?: WorkspaceExplorerActions | null;
	/** 所属 folder 键；缺省主项目（fs:listDir 按 rootKey 解析） */
	rootKey?: string;
	/** folder 失联（exists=false）：渲染灰态提示且不发起 fs:listDir 请求 */
	folderMissing?: boolean;
	/** 共享剪贴板状态（主树与参考树互通；粘贴仅同根启用） */
	clipboard?: ExplorerClipboardState;
	setClipboard?: (c: ExplorerClipboardState) => void;
	/** 目录行「在文件夹中查找」回调（切换搜索视图并限定目录范围） */
	onFindInFolder?: (dirRel: string) => void;
};

/**
 * 资源管理器文件树（主项目树与参考项目树共用同一组件）。
 *
 * 交互与 VS Code 一致：inline 新建/重命名、Ctrl/Shift 多选、键盘导航、
 * 剪切/复制/粘贴、回收站删除（Alt 切换永久删除）、空白区右键、双击空白新建文件。
 */
export const WorkspaceExplorer = forwardRef<WorkspaceExplorerHandle, Props>(function WorkspaceExplorer(
	{
		shell,
		pathStatus,
		treeEpoch,
		onOpenFile,
		directoryIconMode = 'all',
		indentBase = 10,
		indentStep = 14,
		explorerActions: actions,
		rootKey,
		folderMissing = false,
		clipboard = null,
		setClipboard,
		onFindInFolder,
	},
	ref
) {
	const { t } = useI18n();
	const [expanded, setExpanded] = useState<Set<string>>(() => new Set(['']));
	const [cache, setCache] = useState<Record<string, DirListData>>({});
	const [loading, setLoading] = useState<Set<string>>(() => new Set());
	const [menu, setMenu] = useState<ExplorerMenuState | null>(null);
	const menuRef = useRef<HTMLDivElement>(null);
	// 右键菜单钳制后的位置（按菜单实际尺寸收进视口，未测量前为 null 表示隐藏等待）
	const [menuPos, setMenuPos] = useState<{ left: number; top: number; maxHeight: number } | null>(null);
	// 删除确认弹窗进行中：确定按钮 loading 且防重复提交
	const [deleteBusy, setDeleteBusy] = useState(false);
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
				const r = (await shell.invoke('fs:listDir', rel, rootKey ? { rootKey } : undefined)) as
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

	/** 展开/折叠目录：首次展开时拉取该目录列表 */
	const toggleDir = useCallback(
		(rel: string) => {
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
		},
		[cache, loadDir]
	);

	/** 仅展开（未展开且未缓存时拉取；键盘 → 与 inline 新建联动） */
	const expandDir = useCallback(
		(rel: string) => {
			setExpanded((prev) => {
				if (prev.has(rel)) {
					return prev;
				}
				const n = new Set(prev);
				n.add(rel);
				return n;
			});
			if (!cache[rel]) {
				void loadDir(rel);
			}
		},
		[cache, loadDir]
	);

	/** 目录是否展开（键盘 ← 分流用） */
	const isExpanded = useCallback((rel: string) => expandedRef.current.has(rel), []);

	/** 由 rel 找父目录 rel（根返回空串） */
	const parentRelOf = useCallback((rel: string) => {
		const norm = rel.replace(/\\/g, '/');
		const i = norm.lastIndexOf('/');
		return i <= 0 ? '' : norm.slice(0, i);
	}, []);

	/** 交互状态机（多选/键盘/剪贴板/inline/删除确认） */
	const interaction = useExplorerInteraction({
		actions: actions ?? null,
		clipboard,
		setClipboard: setClipboard ?? (() => {}),
		rootKey,
		onOpenFile,
		toggleDir,
		expandDir,
		isExpanded,
		parentRelOf,
	});
	const { selectedRels, focusRel, inlineEdit } = interaction;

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

	/** DFS 可见条目序（键盘导航/范围选择基准；root 起按展开状态下钻） */
	const visibleEntries = useMemo<DirEntry[]>(() => {
		const out: DirEntry[] = [];
		const walk = (rel: string) => {
			const data = cache[rel];
			if (!data) {
				return;
			}
			for (const ent of data.entries) {
				out.push(ent);
				if (ent.isDirectory && expanded.has(ent.rel)) {
					walk(ent.rel);
				}
			}
		};
		walk('');
		return out;
	}, [cache, expanded]);

	/** 对外命令：标题栏 inline 新建 / 折叠全部 */
	useImperativeHandle(
		ref,
		() => ({
			beginCreate: (kind) => interaction.beginCreate(kind, ''),
			collapseAll: () => setExpanded(new Set([''])),
		}),
		[interaction]
	);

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
			const isSelected = selectedRels.has(ent.rel);
			const isFocused = focusRel === ent.rel;
			const isCut = clipboard?.mode === 'cut' && clipboard.items.some((i) => i.rel === ent.rel);
			const isRenamingRow = inlineEdit?.kind === 'rename' && inlineEdit.rel === ent.rel;
			const rowClass = [
				'ref-explorer-row',
				ent.isDirectory ? 'ref-explorer-row--dir' : 'ref-explorer-row--file',
				isSelected ? 'is-selected' : '',
				isFocused ? 'is-focused' : '',
				isCut ? 'is-cut' : '',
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
						data-rel={ent.rel}
						onClick={(e) => interaction.handleRowClick(ent, e, visibleEntries)}
						onContextMenu={
							actions
								? (e) => {
										e.preventDefault();
										e.stopPropagation();
										interaction.syncContextMenuSelection(ent);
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
						{/* inline 重命名：输入行替换行内名称区（与 VS Code 行内编辑一致） */}
						{isRenamingRow ? (
							<ExplorerInlineInput
								edit={inlineEdit!}
								indentPx={0}
								onCommit={(v) => void interaction.commitInlineEdit(v)}
								onCancel={() => interaction.setInlineEdit(null)}
							/>
						) : (
							<button
								type="button"
								className={`ref-explorer-label ${!ent.isDirectory && label ? fileStatusClass(label) : ''} ${ent.isDirectory && !label && nestedDirty ? 'ref-explorer-name--dim-dirty' : ''}`}
								tabIndex={-1}
							>
								{ent.name}
							</button>
						)}
						{label && !ent.isDirectory ? <span className={badgeClass(label)}>{label}</span> : null}
					</div>
					{/* inline 新建输入行：插入于目标目录 children 顶部（与 VS Code 位置语义一致） */}
					{inlineEdit && (inlineEdit.kind === 'new-file' || inlineEdit.kind === 'new-dir') && inlineEdit.parentRel === ent.rel && isOpen ? (
						<ExplorerInlineInput
							edit={inlineEdit}
							indentPx={indentBase + (depth + 1) * indentStep}
							onCommit={(v) => void interaction.commitInlineEdit(v)}
							onCancel={() => interaction.setInlineEdit(null)}
						/>
					) : null}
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

	/** 菜单接线（菜单组件仅渲染）：按菜单目标条目派生动作参数 */
	const menuEnt = menu?.ent ?? null;
	const menuParentRel = menuEnt ? (menuEnt.isDirectory ? menuEnt.rel : parentRelOf(menuEnt.rel)) : '';
	const menuCanBrowser = menuEnt ? !menuEnt.isDirectory && ['.html', '.htm', '.svg'].includes(fileExtLower(menuEnt.name)) : false;
	const runMenu = useCallback((fn: () => void) => {
		setMenu(null);
		fn();
	}, []);
	const menuRunner = useMemo(
		() => ({
			openToSide: () => {
				if (menuEnt && !menuEnt.isDirectory) {
					runMenu(() => void actions?.openToSide(menuEnt.rel));
				}
			},
			openInBrowser: () => menuEnt && runMenu(() => void actions?.openInBrowser(menuEnt.rel)),
			openWithDefault: () => menuEnt && runMenu(() => void actions?.openWithDefault(menuEnt.rel)),
			revealInOs: () => menuEnt && runMenu(() => void actions?.revealInOs(menuEnt.rel)),
			openInTerminal: () => menuEnt && runMenu(() => void actions?.openInTerminal(terminalCwdRelForEntry(menuEnt), rootKey)),
			openInExternalEditor: () => menuEnt && runMenu(() => void actions?.openInExternalEditor(menuEnt.rel, rootKey)),
			createFile: () => runMenu(() => interaction.beginCreate('file', menuParentRel)),
			createFolder: () => runMenu(() => interaction.beginCreate('dir', menuParentRel)),
			findInFolder: () => menuEnt?.isDirectory && runMenu(() => onFindInFolder?.(menuEnt.rel)),
			addToChat: () => menuEnt && runMenu(() => actions?.addToChat(menuEnt.rel, menuEnt.isDirectory)),
			addToNewChat: () => menuEnt && runMenu(() => void actions?.addToNewChat(menuEnt.rel, menuEnt.isDirectory)),
			cut: () => menuEnt && runMenu(() => interaction.cutTarget(menuEnt, visibleEntries)),
			copy: () => menuEnt && runMenu(() => interaction.copyTarget(menuEnt, visibleEntries)),
			paste: () => {
				const dest = menuEnt ? (menuEnt.isDirectory ? menuEnt.rel : menuParentRel) : '';
				runMenu(() => void interaction.pasteInto(dest));
			},
			copyPath: () => menuEnt && runMenu(() => void actions?.copyAbsolutePath(menuEnt.rel)),
			copyRelativePath: () => menuEnt && runMenu(() => void actions?.copyRelativePath(menuEnt.rel)),
			rename: () => menuEnt && runMenu(() => interaction.beginRename(menuEnt)),
			trash: () => menuEnt && runMenu(() => interaction.trashTarget(menuEnt)),
			deletePermanent: () => menuEnt && runMenu(() => interaction.deletePermanentTarget(menuEnt)),
		}),
		[menuEnt, menuParentRel, runMenu, actions, rootKey, interaction, visibleEntries, onFindInFolder]
	);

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

	// 删除确认弹窗目标（来自交互状态机）+ 文案（多选计数/回收站/永久）
	const deleteTarget = interaction.deleteConfirm;
	const deleteCount = deleteTarget?.rels.length ?? 0;

	return (
		<div className="ref-explorer-tree-wrap">
			{/* info 失联 folder：灰态提示替代文件树（不发起任何 fs 请求） */}
			{folderMissing ? (
				<div className="ref-explorer-tree" role="tree">
					<div className="ref-explorer-empty is-missing">{t('app.folderMissingHint')}</div>
				</div>
			) : (
				<div
					className="ref-explorer-tree"
					role="tree"
					tabIndex={0}
					onKeyDown={(e) => interaction.handleKeyDown(e, visibleEntries)}
					onContextMenu={(e) => {
						if ((e.target as HTMLElement).closest('.ref-explorer-row')) {
							return;
						}
						if (!actions) {
							return;
						}
						e.preventDefault();
						setMenuPos(null);
						setMenu({ x: e.clientX, y: e.clientY, ent: null });
					}}
					onDoubleClick={(e) => {
						// info 双击树空白区新建文件（与 VS Code #116676 一致）
						if ((e.target as HTMLElement).closest('.ref-explorer-row')) {
							return;
						}
						interaction.beginCreate('file', '');
					}}
				>
					{inlineEdit && inlineEdit.kind !== 'rename' && inlineEdit.parentRel === '' ? (
						<ExplorerInlineInput
							edit={inlineEdit}
							indentPx={indentBase}
							onCommit={(v) => void interaction.commitInlineEdit(v)}
							onCancel={() => interaction.setInlineEdit(null)}
						/>
					) : null}
					{treeNodes}
				</div>
			)}
			{menu && actions ? (
				<ExplorerContextMenu
					menu={menu}
					menuRef={menuRef}
					clipboard={clipboard}
					rootKey={rootKey}
					canOpenInBrowser={menuCanBrowser}
					runner={menuRunner}
					// 未完成测量前先隐藏，避免按原始坐标闪现后再跳动
					style={{
						left: menuPos?.left ?? menu.x,
						top: menuPos?.top ?? menu.y,
						maxHeight: menuPos?.maxHeight,
						visibility: menuPos ? 'visible' : 'hidden',
					}}
				/>
			) : null}
			{/* 删除确认弹窗：回收站/永久删除双语义，多选显示计数（确定按钮危险样式 + loading 防重复提交） */}
			<EditorThemeModal
				open={deleteTarget != null}
				title={deleteTarget?.permanent ? t('explorer.deletePermanentModalTitle') : t('explorer.deleteModalTitle')}
				okText={deleteTarget?.permanent ? t('explorer.btnDeletePermanently') : t('explorer.btnMoveToTrash')}
				cancelText={t('common.cancel')}
				okButtonProps={{ danger: true }}
				confirmLoading={deleteBusy}
				getContainer={false}
				zIndex={12000}
				onOk={() => {
					void (async () => {
						setDeleteBusy(true);
						try {
							await interaction.confirmDelete();
						} finally {
							setDeleteBusy(false);
						}
					})();
				}}
				onCancel={() => {
					setDeleteBusy(false);
					interaction.cancelDelete();
				}}
			>
				<p>
					{deleteTarget
						? deleteCount > 1
							? t(deleteTarget.permanent ? 'explorer.deletePermanentConfirmMultiple' : 'explorer.deleteTrashConfirmMultiple', { count: String(deleteCount) })
							: t(
									deleteTarget.permanent
										? deleteTarget.isDir
											? 'explorer.deletePermanentConfirmDir'
											: 'explorer.deletePermanentConfirmFile'
										: deleteTarget.isDir
											? 'explorer.deleteTrashConfirmDir'
											: 'explorer.deleteTrashConfirmFile'
								)
						: ''}
				</p>
			</EditorThemeModal>
		</div>
	);
});
