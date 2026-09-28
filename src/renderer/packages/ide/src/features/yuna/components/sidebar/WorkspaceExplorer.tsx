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
	type DragEvent,
	type ReactNode,
} from 'react';
import { FileTypeIcon } from '../common/fileTypeIcons';
import { EditorThemeModal } from '../common/editorThemeModal.styles';
import { useI18n } from '../../i18n';
import { useExplorerInteraction } from '../../hooks/useExplorerInteraction';
import { MAIN_ROOT_KEY } from '../../utils/workspaceFolders';
import {
	EXPLORER_DRAG_MIME,
	canDropInternalInto,
	dropDirForEntry,
	getExplorerDragPayload,
	isExternalFilesDrag,
	isInternalExplorerDrag,
	movableDragItems,
	serializeExplorerDragPayload,
	setExplorerDragPayload,
} from '../../utils/explorerDropImport';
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
		selectedRel,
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
	// 目录列表缓存镜像（拖放落盘后判断哪些目录需要重载用，避免闭包读到过期 state）
	const cacheRef = useRef(cache);
	cacheRef.current = cache;
	// 拖放悬停行（仓外导入与仓内移动共用一个视觉态；null 表示无）
	const [dropRowRel, setDropRowRel] = useState<string | null>(null);
	// 树空白区（树根）是否为投放目标
	const [rootDropActive, setRootDropActive] = useState(false);
	// 树容器引用（定位行滚动查询用）
	const treeElRef = useRef<HTMLDivElement | null>(null);
	// 上次自动定位的 rel（同一文件不重复定位滚动）
	const lastRevealedRef = useRef<string | null>(null);
	// 定位会话序号（并发 reveal 竞态防御：await 恢复后校验非最新则放弃，防旧定位覆盖新选中）
	const revealSeqRef = useRef(0);
	// 目录列表加载中请求合并（同目录并发 loadDir 共享同一 Promise，防重复 IPC）
	const inflightDirsRef = useRef<Map<string, Promise<void>>>(new Map());

	const statusPaths = useMemo(() => Object.keys(pathStatus), [pathStatus]);

	const loadDir = useCallback(
		async (rel: string): Promise<void> => {
			// info 失联 folder 不发起 fs:listDir 请求（磁盘不可达，避免无效 IPC 与错误态）
			if (folderMissing) {
				return;
			}
			// 并发去重：同目录加载中直接复用在途 Promise
			const inflight = inflightDirsRef.current.get(rel);
			if (inflight) {
				return inflight;
			}
			const task = (async () => {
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
			})().finally(() => {
				inflightDirsRef.current.delete(rel);
			});
			inflightDirsRef.current.set(rel, task);
			return task;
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
	const { selectedRels, focusRel, inlineEdit, setSelectedRels } = interaction;

	/**
	 * 定位条目（VSCode reveal in explorer 语义）：展开祖先目录（逐级等待目录列表加载）
	 * → 单选该行 → 滚动到可见。selectedRel 变化时自动触发。
	 */
	const revealEntry = useCallback(
		async (rel: string) => {
			const norm = rel.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
			if (!norm) {
				return;
			}
			// 竞态防御：快速切换文件时旧定位流程的 await 恢复后不再覆盖新定位
			const seq = ++revealSeqRef.current;
			// 祖先目录序（根 '' 起；尾段为文件名本身不入列）
			const segs = norm.split('/');
			segs.pop();
			const ancestors: string[] = [''];
			let acc = '';
			for (const seg of segs) {
				acc = acc ? `${acc}/${seg}` : seg;
				ancestors.push(acc);
			}
			// 展开全部祖先目录
			setExpanded((prev) => {
				let changed = false;
				const n = new Set(prev);
				for (const a of ancestors) {
					if (!n.has(a)) {
						n.add(a);
						changed = true;
					}
				}
				return changed ? n : prev;
			});
			// 逐级确保目录列表已加载（未加载时 await，保证子级行可渲染）
			for (const a of ancestors) {
				if (!cacheRef.current[a]) {
					await loadDir(a);
				}
				if (revealSeqRef.current !== seq) {
					return;
				}
			}
			// 单选定位行（覆盖多选态）
			setSelectedRels(new Set([norm]));
			// 等行渲染后滚动到可见（双 rAF 确保展开后的 DOM 已提交）
			requestAnimationFrame(() => {
				requestAnimationFrame(() => {
					if (revealSeqRef.current !== seq) {
						return;
					}
					const el = treeElRef.current?.querySelector<HTMLElement>(`[data-rel="${CSS.escape(norm)}"]`);
					el?.scrollIntoView({ block: 'nearest' });
				});
			});
		},
		[loadDir, setSelectedRels]
	);

	// 激活文件变化 → 自动定位（空 rel 或同文件重复触发跳过）
	useEffect(() => {
		const rel = selectedRel.trim().replace(/\\/g, '/');
		if (!rel || rel === lastRevealedRef.current) {
			return;
		}
		lastRevealedRef.current = rel;
		void revealEntry(rel);
	}, [selectedRel, revealEntry]);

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

	/** 本树根键（缺省主项目）：仓内拖拽不支持跨根搬运的判定基准 */
	const treeRootKey = rootKey ?? MAIN_ROOT_KEY;

	/** 行的投放目标目录：目录行=自身；文件行=所在目录 */
	const dropDirOf = useCallback((ent: DirEntry) => dropDirForEntry(ent, parentRelOf), [parentRelOf]);

	/** 仓内拖拽可否落到该目录（同根 + 非自身/子目录 + 至少一项需要移动） */
	const canDropDirFromExplorer = useCallback(
		(destDirRel: string): boolean => {
			const payload = getExplorerDragPayload();
			if (!payload) {
				return false;
			}
			return canDropInternalInto({ payload, destDirRel, rootKey: treeRootKey, parentRelOf });
		},
		[treeRootKey, parentRelOf]
	);

	/** 落盘后重载受影响目录（仅重载可见目录：树根、已展开或已缓存） */
	const reloadDirs = useCallback(
		async (dirs: string[]) => {
			const targets = [
				...new Set(
					dirs.filter(
						(d) => d === '' || expandedRef.current.has(d) || cacheRef.current[d] != null
					)
				),
			];
			await Promise.all(targets.map((d) => loadDir(d)));
		},
		[loadDir]
	);

	/** 投放执行（行与空白区共用）：仓内拖拽=移动，仓外文件=复制导入 */
	const performDrop = useCallback(
		async (e: DragEvent<HTMLDivElement>, destDirRel: string) => {
			if (!actions) {
				return;
			}
			const types = Array.from(e.dataTransfer.types);
			if (isInternalExplorerDrag(types)) {
				// info 在途载荷必须在事件冒泡到 window 兜底清理前同步读取
				const payload = getExplorerDragPayload();
				setExplorerDragPayload(null);
				if (!payload) {
					return;
				}
				// info 二次门禁（与 dragover 判定同源）：兜底拦截跨根投放与目录拖进自身/子目录
				if (!canDropInternalInto({ payload, destDirRel, rootKey: treeRootKey, parentRelOf })) {
					return;
				}
				const items = movableDragItems(payload, destDirRel, parentRelOf);
				if (items.length === 0) {
					return;
				}
				const ok = await actions.moveEntries(destDirRel, items);
				if (ok) {
					expandDir(destDirRel);
					await reloadDirs([destDirRel, ...items.map((i) => parentRelOf(i.rel))]);
				}
				return;
			}
			if (isExternalFilesDrag(types)) {
				const absPaths: string[] = [];
				for (const file of Array.from(e.dataTransfer.files ?? [])) {
					const abs = shell.getPathForFile?.(file) ?? null;
					if (abs) {
						absPaths.push(abs);
					}
				}
				if (absPaths.length === 0) {
					return;
				}
				const ok = await actions.importEntries(destDirRel, absPaths);
				if (ok) {
					expandDir(destDirRel);
					await reloadDirs([destDirRel]);
				}
			}
		},
		[actions, shell, treeRootKey, parentRelOf, expandDir, reloadDirs]
	);

	/** 拖拽源：构造在途载荷（拖拽行在多选集合内时整批携带）并写入自定义 MIME 供目标判定 */
	const handleRowDragStart = useCallback(
		(e: DragEvent<HTMLDivElement>, ent: DirEntry) => {
			if (!actions) {
				e.preventDefault();
				return;
			}
			const dirMap = new Map(visibleEntries.map((row) => [row.rel, row.isDirectory]));
			const rels =
				selectedRels.has(ent.rel) && selectedRels.size > 1 ? [...selectedRels] : [ent.rel];
			const payload = {
				rootKey: treeRootKey,
				items: rels.map((rel) => ({
					rel,
					isDir: dirMap.get(rel) ?? (rel === ent.rel ? ent.isDirectory : false),
				})),
			};
			setExplorerDragPayload(payload);
			e.dataTransfer.effectAllowed = 'move';
			e.dataTransfer.setData(EXPLORER_DRAG_MIME, serializeExplorerDragPayload(payload));
		},
		[actions, visibleEntries, selectedRels, treeRootKey]
	);

	/** 拖拽结束：清除在途载荷与全部投放高亮（含未成功投放的情况） */
	const handleRowDragEnd = useCallback(() => {
		setExplorerDragPayload(null);
		setDropRowRel(null);
		setRootDropActive(false);
	}, []);

	/** 行内拖入：可投放才阻止默认行为并给出光标语义，不可投放保持拒绝光标 */
	const handleRowDragOver = useCallback(
		(e: DragEvent<HTMLDivElement>, ent: DirEntry) => {
			if (!actions) {
				return;
			}
			const types = Array.from(e.dataTransfer.types);
			const internal = isInternalExplorerDrag(types);
			if (!internal && !isExternalFilesDrag(types)) {
				return;
			}
			if (internal && !canDropDirFromExplorer(dropDirOf(ent))) {
				e.dataTransfer.dropEffect = 'none';
				return;
			}
			e.preventDefault();
			// info 阻止冒泡：否则树容器（树根投放目标）会同时进入投放态形成双重高亮
			e.stopPropagation();
			e.dataTransfer.dropEffect = internal ? 'move' : 'copy';
			setDropRowRel(ent.rel);
		},
		[actions, canDropDirFromExplorer, dropDirOf]
	);

	/** 行内拖离：清除本行高亮（阻止冒泡，避免误清树容器投放态） */
	const handleRowDragLeave = useCallback((e: DragEvent<HTMLDivElement>, ent: DirEntry) => {
		e.stopPropagation();
		setDropRowRel((prev) => (prev === ent.rel ? null : prev));
	}, []);

	/** 行内放下：落点为该行的投放目录（目录行=自身，文件行=所在目录） */
	const handleRowDrop = useCallback(
		(e: DragEvent<HTMLDivElement>, ent: DirEntry) => {
			e.preventDefault();
			e.stopPropagation();
			setDropRowRel(null);
			setRootDropActive(false);
			void performDrop(e, dropDirOf(ent));
		},
		[performDrop, dropDirOf]
	);

	/** 树空白区拖入：落点为树根（行内事件已阻止冒泡，不会走到这里） */
	const handleTreeDragOver = useCallback(
		(e: DragEvent<HTMLDivElement>) => {
			if (!actions) {
				return;
			}
			const types = Array.from(e.dataTransfer.types);
			const internal = isInternalExplorerDrag(types);
			if (!internal && !isExternalFilesDrag(types)) {
				return;
			}
			if (internal && !canDropDirFromExplorer('')) {
				e.dataTransfer.dropEffect = 'none';
				return;
			}
			e.preventDefault();
			e.dataTransfer.dropEffect = internal ? 'move' : 'copy';
			setRootDropActive(true);
		},
		[actions, canDropDirFromExplorer]
	);

	/** 树空白区拖离：确实离开树容器时才清除高亮（在子元素之间移动不触发） */
	const handleTreeDragLeave = useCallback((e: DragEvent<HTMLDivElement>) => {
		if (e.currentTarget.contains(e.relatedTarget as Node | null)) {
			return;
		}
		setRootDropActive(false);
	}, []);

	/** 树空白区放下：投放到树根 */
	const handleTreeDrop = useCallback(
		(e: DragEvent<HTMLDivElement>) => {
			e.preventDefault();
			setDropRowRel(null);
			setRootDropActive(false);
			void performDrop(e, '');
		},
		[performDrop]
	);

	// info 拖拽在树外结束（窗口任意位置的拖拽结束/放下）时兜底清理投放态与在途载荷，防止状态残留
	useEffect(() => {
		const clearDragState = () => {
			setDropRowRel(null);
			setRootDropActive(false);
			setExplorerDragPayload(null);
		};
		window.addEventListener('dragend', clearDragState);
		window.addEventListener('drop', clearDragState);
		return () => {
			window.removeEventListener('dragend', clearDragState);
			window.removeEventListener('drop', clearDragState);
		};
	}, []);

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
				dropRowRel === ent.rel ? 'is-drop-target' : '',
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
						// info 行可拖拽（仓内移动）；重命名输入行禁用拖拽，避免与行内文本选择冲突
						draggable={Boolean(actions) && !isRenamingRow}
						onDragStart={(e) => handleRowDragStart(e, ent)}
						onDragEnd={handleRowDragEnd}
						onDragOver={(e) => handleRowDragOver(e, ent)}
						onDragLeave={(e) => handleRowDragLeave(e, ent)}
						onDrop={(e) => handleRowDrop(e, ent)}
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
					ref={treeElRef}
					className={`ref-explorer-tree ${rootDropActive ? 'is-root-drop-target' : ''}`}
					role="tree"
					tabIndex={0}
					// info 树空白区=树根投放目标；行内事件已 stopPropagation，两者不会同时进入投放态
					onDragOver={handleTreeDragOver}
					onDragLeave={handleTreeDragLeave}
					onDrop={handleTreeDrop}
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
