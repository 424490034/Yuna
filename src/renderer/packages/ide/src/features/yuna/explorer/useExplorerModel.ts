/**
 * useExplorerModel — 资源管理器 React 绑定：多根模型持有、fs:listDir 懒加载编排、
 * fsEpoch watch 重拉 diff 合并、reveal 逐级定位（B2.1-B2.3）与 autoRevealExclude。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createExplorerModel, type ExplorerModel, type ExplorerNode } from './explorerModel';
import { flattenRows, type ExplorerRow } from './flattenRows';
import type { ExplorerSortOrder } from './explorerSort';
import { nestSiblings } from './explorerFileNesting';
import { useExplorerSortLexicographic } from './explorerSortPrefs';
import { useExplorerInlineEdit } from './useExplorerInlineEdit';
import type { ExplorerSelectionState } from './behaviorTable';
import type { DirListData, ExplorerInlineEdit } from './types';
import { DEFAULT_AUTO_REVEAL_EXCLUDE, isPathOrAncestorExcluded } from '../../../../../../../shared/ide/explorerGlob';
import { deriveTreeWorkspaceKey, readPersistedTreeState, writePersistedTreeState } from './treeStatePersistence';
import { useTreeStateRestore, type TreeRestoreLoadStatus } from './useTreeStateRestore';

/** 展开态持久化防抖时长（毫秒） */
const TREE_STATE_PERSIST_DEBOUNCE_MS = 300;

/** hook 参数（shell 可缺省：IDE 窗口初始化早期 yunaShell 尚未注入） */
export type UseExplorerModelParams = {
	/** 渲染进程 shell API（fs:listDir 逐参展开调用） */
	shell: NonNullable<Window['yunaShell']> | undefined;
	/** 根清单（主树=当前 workspace 单根；参考树=参考项目单根；模型天然支持多根） */
	roots: { rootKey: string; label: string; exists: boolean }[];
	/** 工作区持久化标识（展开态按此隔离；缺省按路径形态根键推导，无法推导时不持久化） */
	persistKey?: string;
	/** 外部刷新信号（useWorkspaceFileWatcher 防抖后的自增 epoch；变化时重拉已加载目录 diff 合并） */
	fsEpoch: number;
	/** 编辑器激活文件 reveal（VS Code 语义：传入时逐级加载定位并选中） */
	revealTarget: { rootKey: string; rel: string } | null;
	/** 自动定位排除规则（explorer.autoRevealExclude；缺省用默认值） */
	autoRevealExclude?: readonly string[];
	/** 新建提交回调（动作桥注入；缺省拒绝提交保持编辑态。rootKey=目标根键，多根树必传） */
	onCommitNew?: (rootKey: string, parentRel: string, name: string, kind: 'file' | 'dir') => Promise<boolean>;
	/** 重命名提交回调（动作桥注入；缺省拒绝提交保持编辑态。rootKey=条目所属根键） */
	onCommitRename?: (rootKey: string, rel: string, isDir: boolean, nextName: string) => Promise<boolean>;
	/** 同级排序模式（持久化偏好注入；缺省 default=文件夹在前按名） */
	sortOrder?: ExplorerSortOrder;
	/** 同级排序反转（explorer.sortOrderReverse） */
	sortReverse?: boolean;
	/** 压缩单链目录（explorer.compactFolders） */
	compactFolders?: boolean;
	/** 文件嵌套配置（explorer.fileNesting） */
	fileNesting?: { enabled: boolean; expand: boolean; patterns: Record<string, string> };
	/** 自定义隐藏 glob（files.exclude） */
	filesExcludePatterns?: string[];
	/** .gitignore 置灰标记开关（true=fs:listDir 请求 ignored 标记；false=跳过主进程 check-ignore 查询） */
	markGitIgnored?: boolean;
	/** 打开文件相对路径（按根；files.exclude 豁免用） */
	visibleRelsByRoot?: Record<string, string[]>;
	/** 过滤生效时平铺：为 true 时不套用文件嵌套 */
	bypassNesting?: boolean;
	/** 单根工作区首次加载自动展开（explorer.expandSingleFolderWorkspaces；多根沿用原行为） */
	expandSingleFolderWorkspaces?: boolean;
	/** 目录加载失败回调（非根目录；根目录失败由 rootErrorKeys 表达） */
	onLoadFailed?: (info: { rootKey: string; rel: string; isRoot: boolean }) => void;
};

/** hook 产出（ExplorerTree 消费契约） */
export type UseExplorerModelResult = {
	/** 可见行（展开态 + default 排序扁平化结果） */
	rows: ExplorerRow[];
	/** 展开集合（键 rootKey:rel） */
	expanded: ReadonlySet<string>;
	/** 切换目录展开/折叠（展开未加载目录触发懒加载） */
	toggleDir: (rootKey: string, rel: string) => void;
	/** 折叠全部 */
	collapseAll: () => void;
	/** 选择状态（焦点/选中集/anchor 分离） */
	selection: ExplorerSelectionState;
	/** 写入选择状态 */
	setSelection: (s: ExplorerSelectionState) => void;
	/** 手动刷新（B10.2：重拉全部已加载目录） */
	refresh: () => void;
	/** 确保目录已加载（reveal 逐级定位用） */
	ensureDirLoaded: (rootKey: string, rel: string) => Promise<void>;
	/** 展开目录（幂等：已展开不变；未加载触发懒加载）——新建时定位目标目录用 */
	expandDir: (rootKey: string, rel: string) => void;
	/** 切换任意展开键（文件嵌套行折叠用） */
	toggleExpandedKey: (key: string) => void;
	/** 内联编辑状态机（新建/重命名共用） */
	inlineEdit: ReturnType<typeof useExplorerInlineEdit>;
	/** 目录列表是否被截断（渲染截断标记行） */
	isTruncated: (rootKey: string, rel: string) => boolean;
	/** 截断目录的实际条目总数 */
	truncatedTotal: (rootKey: string, rel: string) => number;
	/** 根目录加载失败集合（根行渲染错误标记用） */
	rootErrorKeys: ReadonlySet<string>;
	/** 目录子项名集合（外部拖入同名冲突预判用；未加载返回空集） */
	childNamesOf: (rootKey: string, rel: string) => ReadonlySet<string>;
};

/** 默认提交回调（未注入动作桥时拒绝提交） */
async function rejectCommit(): Promise<boolean> {
	return false;
}

/** 默认重命名提交回调（未注入动作桥时拒绝提交） */
async function rejectCommitRename(): Promise<boolean> {
	return false;
}

/** autoRevealExclude 规则由 explorerRevealTarget 统一计算，此处不再做硬编码段名判断 */

/** fs:listDir 返回形状守卫（mock 无 ok 字段；真实协议 ok:false 视为失败） */
function isDirListData(v: unknown): v is DirListData {
	if (!v || typeof v !== 'object') {
		return false;
	}
	const rec = v as { ok?: unknown; entries?: unknown };
	if (rec.ok === false) {
		return false;
	}
	return Array.isArray(rec.entries);
}

/**
 * 资源管理器数据编排 hook。
 * @param p 参数（shell/根清单/fsEpoch/revealTarget/可选提交回调）
 */
export function useExplorerModel(p: UseExplorerModelParams): UseExplorerModelResult {
	const { roots, fsEpoch, revealTarget } = p;
	/** 工作区持久化标识（显式参数优先，其次按路径形态根键推导；空串=不持久化） */
	const treeWorkspaceKey = useMemo(() => deriveTreeWorkspaceKey(p.persistKey, roots ?? []), [p.persistKey, roots]);
	/** 根清单内容签名（以字符串作为 effect 依赖，避免上层每次渲染新建数组导致 effect 反复重启） */
	const rootsSig = useMemo(
		() => (roots ?? []).map((r) => `${r.rootKey}:${r.exists ? 1 : 0}:${r.label}`).join('|'),
		[roots],
	);
	/** 参数快照（异步回调读最新值，避免 effect 依赖膨胀） */
	const paramsRef = useRef(p);
	paramsRef.current = p;
	/** 多根模型（首次渲染惰性创建，引用恒定） */
	const modelRef = useRef<ExplorerModel | null>(null);
	if (!modelRef.current) {
		modelRef.current = createExplorerModel((p.roots ?? []).map((r) => ({ rootKey: r.rootKey, label: r.label })));
	}
	/** 树结构版本号（模型可变，bump 驱动 rows 重算） */
	const [version, setVersion] = useState(0);
	/** 展开态恢复世代（根目录加载完成后自增，驱动恢复加载器） */
	const [restoreEpoch, setRestoreEpoch] = useState(0);
	/** 根目录加载失败集合（根行错误标记） */
	const [rootErrorKeys, setRootErrorKeys] = useState<ReadonlySet<string>>(() => new Set<string>());
	/** 展开集合（键 rootKey:rel；挂载时从工作区持久化恢复） */
	const [expanded, setExpandedState] = useState<ReadonlySet<string>>(() => readPersistedTreeState(treeWorkspaceKey));
	/** 展开集合镜像（applyExpanded 同步维护，reveal 行匹配读取） */
	const expandedRef = useRef<ReadonlySet<string>>(expanded);
	/** 已应用持久化状态的工作区标识（工作区切换检测基准） */
	const restoredWorkspaceKeyRef = useRef(treeWorkspaceKey);
	/** 当前工作区标识镜像（防抖写入/卸载落盘读取最新值） */
	const workspaceKeyRef = useRef(treeWorkspaceKey);
	workspaceKeyRef.current = treeWorkspaceKey;
	/** 上次已持久化的展开集合引用（相同引用跳过重复写） */
	const lastPersistedSetRef = useRef<ReadonlySet<string>>(expandedRef.current);
	/** 上次已持久化的工作区标识 */
	const lastPersistedKeyRef = useRef(treeWorkspaceKey);
	/** 展开态防抖写入计时器 */
	const persistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	/** 选择状态 */
	const [selection, setSelection] = useState<ExplorerSelectionState>({ focusKey: null, selected: new Set(), anchorKey: null });
	/** fsEpoch 上次消费值（变化检测基准） */
	const lastEpochRef = useRef(p.fsEpoch);
	/** 排序模式上次消费值（切换到 modified 时补拉 mtime） */
	const lastSortOrderRef = useRef(p.sortOrder);
	/** files.exclude 上次消费签名（变化时重拉已加载目录） */
	const lastExcludeSigRef = useRef(JSON.stringify(p.filesExcludePatterns ?? []));
	/** 打开文件集合上次消费签名（files.exclude 豁免变化时重拉） */
	const lastVisibleSigRef = useRef(JSON.stringify(p.visibleRelsByRoot ?? {}));
	/** .gitignore 置灰开关上次消费值（切换时重拉已加载目录） */
	const lastMarkGitIgnoredRef = useRef(p.markGitIgnored !== false);
	/** 根清单内容签名（上次消费值；仅内容变化时应用默认展开） */
	const rootsSigRef = useRef<string | null>(null);
	/** 同级既有名集合解析（B5.5 冲突校验：新建取目标父目录子名，重命名取其父目录子名；均按条目所属根） */
	const getSiblingNames = useCallback((e: Exclude<ExplorerInlineEdit, null>): ReadonlySet<string> => {
		// 重命名取条目自身父目录，新建取目标父目录（rootKey 由编辑态携带，多根树按根查模型）
		const parentRel = e.kind === 'rename' ? e.rel.slice(0, e.rel.lastIndexOf('/')) : e.parentRel;
		const parent = modelRef.current?.getNode(e.rootKey, parentRel);
		return new Set((parent?.children ?? []).map((c) => c.name));
	}, []);

	/** bump 版本驱动 rows 重算 */
	const bumpVersion = useCallback(() => setVersion((v) => v + 1), []);

	/** bump 恢复世代（根目录就绪后触发恢复加载器扫描） */
	const bumpRestoreEpoch = useCallback(() => setRestoreEpoch((v) => v + 1), []);

	/** 展开集合统一写入口：updater 基于镜像计算，返回原引用时跳过 setState（bail-out 防死循环） */
	const applyExpanded = useCallback((updater: (prev: ReadonlySet<string>) => ReadonlySet<string>) => {
		const next = updater(expandedRef.current);
		if (next === expandedRef.current) {
			return;
		}
		expandedRef.current = next;
		setExpandedState(next);
	}, []);

	// 工作区切换：先把旧工作区待写状态落盘，再重读目标工作区展开集合（避免串工作区）
	useEffect(() => {
		if (treeWorkspaceKey === restoredWorkspaceKeyRef.current) {
			return;
		}
		/** 切换前的工作区标识 */
		const previousKey = restoredWorkspaceKeyRef.current;
		if (previousKey) {
			writePersistedTreeState(previousKey, expandedRef.current);
		}
		restoredWorkspaceKeyRef.current = treeWorkspaceKey;
		if (persistTimerRef.current) {
			clearTimeout(persistTimerRef.current);
			persistTimerRef.current = null;
		}
		applyExpanded(() => readPersistedTreeState(treeWorkspaceKey));
		// 记录基准：本次恢复不算用户改动，防抖写入不会把旧集合写进新键
		lastPersistedKeyRef.current = treeWorkspaceKey;
		lastPersistedSetRef.current = expandedRef.current;
	}, [treeWorkspaceKey, applyExpanded]);

	// 展开态变化：防抖持久化（引用未变或工作区未变时跳过重复写）
	useEffect(() => {
		if (!treeWorkspaceKey) {
			return;
		}
		if (lastPersistedKeyRef.current === treeWorkspaceKey && lastPersistedSetRef.current === expanded) {
			return;
		}
		if (persistTimerRef.current) {
			clearTimeout(persistTimerRef.current);
		}
		persistTimerRef.current = setTimeout(() => {
			persistTimerRef.current = null;
			// 定时器触发时读最新镜像，避免闭包持有过期集合
			lastPersistedKeyRef.current = treeWorkspaceKey;
			lastPersistedSetRef.current = expandedRef.current;
			writePersistedTreeState(treeWorkspaceKey, expandedRef.current);
		}, TREE_STATE_PERSIST_DEBOUNCE_MS);
		return () => {
			if (persistTimerRef.current) {
				clearTimeout(persistTimerRef.current);
				persistTimerRef.current = null;
			}
		};
	}, [expanded, treeWorkspaceKey]);

	// 卸载：把防抖窗口内的最新展开态落盘（切换工作区由上方 effect 负责）
	useEffect(() => {
		return () => {
			if (persistTimerRef.current) {
				clearTimeout(persistTimerRef.current);
				persistTimerRef.current = null;
			}
			/** 卸载时的工作区标识 */
			const key = workspaceKeyRef.current;
			if (!key) {
				return;
			}
			if (lastPersistedKeyRef.current === key && lastPersistedSetRef.current === expandedRef.current) {
				return;
			}
			writePersistedTreeState(key, expandedRef.current);
		};
	}, []);

	/** 写入/清除根目录加载失败标记 */
	const setRootError = useCallback((rootKey: string, failed: boolean) => {
		setRootErrorKeys((prev) => {
			const has = prev.has(rootKey);
			if (failed === has) {
				return prev;
			}
			const next = new Set(prev);
			if (failed) {
				next.add(rootKey);
			} else {
				next.delete(rootKey);
			}
			return next;
		});
	}, []);

	/** 上报目录加载失败（根目录标记错误，其余目录走提示通道） */
	const reportLoadFailure = useCallback(
		(rootKey: string, rel: string) => {
			if (rel === '') {
				setRootError(rootKey, true);
				return;
			}
			paramsRef.current.onLoadFailed?.({ rootKey, rel, isRoot: false });
		},
		[setRootError],
	);

	/**
	 * 拉取目录并合入模型（成功 diff 复用引用；失败静默缓存空态防抖动）。
	 * @returns 加载结果状态（not-found=协议明确失败，供恢复器清理陈旧展开键）
	 */
	const fetchDir = useCallback(
		async (rootKey: string, rel: string): Promise<TreeRestoreLoadStatus> => {
			const shell = paramsRef.current.shell;
			if (!shell) {
				return 'skipped';
			}
			try {
				const data = await shell.invoke('fs:listDir', rel, {
					rootKey,
					// info 仅 modified 排序需要逐条 mtime，其余排序不读元数据
					metadata: paramsRef.current.sortOrder === 'modified',
					excludePatterns: paramsRef.current.filesExcludePatterns ?? [],
					// info 置灰开关关闭时跳过 ignored 标记：主进程不再执行 git check-ignore
					ignored: paramsRef.current.markGitIgnored !== false,
					visibleRels: paramsRef.current.visibleRelsByRoot?.[rootKey] ?? [],
				});
				if (isDirListData(data)) {
					modelRef.current?.loadDir(rootKey, rel, {
						entries: data.entries,
						truncated: !!data.truncated,
						total: data.total ?? data.entries.length,
					});
					if (rel === '') {
						setRootError(rootKey, false);
					}
					bumpVersion();
					return 'loaded';
				}
				// 协议返回 ok:false（目录已不存在/越界/不可读）：按 not-found 处理，便于清理陈旧展开键
				if (data && typeof data === 'object' && (data as { ok?: unknown }).ok === false) {
					reportLoadFailure(rootKey, rel);
					return 'not-found';
				}
				reportLoadFailure(rootKey, rel);
				return 'failed';
			} catch {
				// 加载失败：已加载目录保留旧 children 等待下次 fsEpoch 重试；未加载目录缓存空态防抖动
				const node = modelRef.current?.getNode(rootKey, rel);
				if (node && !node.loaded) {
					modelRef.current?.loadDir(rootKey, rel, { entries: [], truncated: false, total: 0 });
					bumpVersion();
				}
				reportLoadFailure(rootKey, rel);
				return 'failed';
			}
		},
		[bumpVersion, setRootError, reportLoadFailure],
	);

	/** 确保目录已加载并返回结果（节点缺失/非目录/已加载返回 skipped） */
	const ensureDirLoadedStatus = useCallback(
		async (rootKey: string, rel: string): Promise<TreeRestoreLoadStatus> => {
			const node = modelRef.current?.getNode(rootKey, rel);
			if (!node || node.kind !== 'dir') {
				return 'skipped';
			}
			if (node.loaded) {
				return 'loaded';
			}
			return fetchDir(rootKey, rel);
		},
		[fetchDir],
	);

	/** 确保目录已加载（已加载或非目录直接返回） */
	const ensureDirLoaded = useCallback(
		async (rootKey: string, rel: string): Promise<void> => {
			await ensureDirLoadedStatus(rootKey, rel);
		},
		[ensureDirLoadedStatus],
	);

	/** 移除陈旧展开键（恢复加载返回 not-found 时清理） */
	const pruneExpandedKey = useCallback(
		(key: string) => {
			applyExpanded((prev) => {
				if (!prev.has(key)) {
					return prev;
				}
				const next = new Set(prev);
				next.delete(key);
				return next;
			});
		},
		[applyExpanded],
	);

	// 展开态恢复加载：根目录加载完成后补齐持久化展开目录的子项，并清理已不存在的陈旧键
	useTreeStateRestore({
		workspaceKey: treeWorkspaceKey,
		restoreEpoch,
		// info 读镜像而非渲染闭包：工作区切换 effect 与恢复 effect 同批执行，闭包内的 expanded 仍是旧值
		getExpanded: () => expandedRef.current,
		rootKeys: (roots ?? []).map((r) => r.rootKey),
		ensureDirLoadedStatus,
		onPruneKey: pruneExpandedKey,
	});

	/** 新建提交桥：成功后展开并加载父目录、选中新条目（VS Code 新建语义；rootKey=目标根） */
	const handleCommitNew = useCallback(
		async (rootKey: string, parentRel: string, name: string, kind: 'file' | 'dir'): Promise<boolean> => {
			const ok = await (paramsRef.current.onCommitNew ?? rejectCommit)(rootKey, parentRel, name, kind);
			if (!ok) {
				return false;
			}
			if (parentRel) {
				applyExpanded((prev) => {
					if (prev.has(`${rootKey}:${parentRel}`)) {
						return prev;
					}
					const next = new Set(prev);
					next.add(`${rootKey}:${parentRel}`);
					return next;
				});
				await ensureDirLoaded(rootKey, parentRel);
			}
			// VS Code：新建后选中并 reveal 新条目（name 可能含多级路径）
			const newRel = parentRel ? `${parentRel}/${name}` : name;
			const model = modelRef.current;
			if (model) {
				const nextRows = flattenRows(model, { expanded: expandedRef.current, order: 'default' });
				// info 按归属根限定匹配：多根树同名 rel 时只选本次新建根下的条目
				const hit = nextRows.find(
					(r) => r.node.rootKey === rootKey && (r.node.rel === newRel || r.trail.some((n) => n.rel === newRel)),
				);
				if (hit) {
					setSelection({ focusKey: hit.key, selected: new Set([hit.key]), anchorKey: hit.key });
				}
			}
			return true;
		},
		[applyExpanded, ensureDirLoaded],
	);

	/** 重命名提交桥：成功后立即重拉所在目录并选中新名（不等文件监听/git 快照：改名后树即时反映新名） */
	const handleCommitRename = useCallback(
		async (rootKey: string, rel: string, isDir: boolean, nextName: string): Promise<boolean> => {
			const ok = await (paramsRef.current.onCommitRename ?? rejectCommitRename)(rootKey, rel, isDir, nextName);
			if (!ok) {
				return false;
			}
			// 父目录 rel（根级条目为 ''）
			const slash = rel.lastIndexOf('/');
			const parentRel = slash > 0 ? rel.slice(0, slash) : '';
			await fetchDir(rootKey, parentRel);
			// 选中新名条目（改名后条目保持选中）
			const newRel = parentRel ? `${parentRel}/${nextName}` : nextName;
			const model = modelRef.current;
			if (model) {
				const nextRows = flattenRows(model, { expanded: expandedRef.current, order: 'default' });
				const hit = nextRows.find(
					(r) => r.node.rootKey === rootKey && (r.node.rel === newRel || r.trail.some((n) => n.rel === newRel)),
				);
				if (hit) {
					setSelection({ focusKey: hit.key, selected: new Set([hit.key]), anchorKey: hit.key });
				}
			}
			return true;
		},
		[fetchDir],
	);

	/** 内联编辑状态机（新建/重命名共用；提交按编辑态所属根分派） */
	const inlineEdit = useExplorerInlineEdit({
		onCommitNew: handleCommitNew,
		onCommitRename: handleCommitRename,
		getSiblingNames,
	});

	// 根清单同步 + exists 根默认展开 + fsEpoch 变化重拉已加载目录
	useEffect(() => {
		const model = modelRef.current;
		if (!model) {
			return;
		}
		/** 竞态标记（清理函数置位） */
		let cancelled = false;
		/** 根规格快照（读最新参数，effect 只随内容签名重启） */
		const rootSpecs = paramsRef.current.roots ?? [];
		// 同步根清单（同名根保留加载状态）
		model.setRoots(rootSpecs.map((r) => ({ rootKey: r.rootKey, label: r.label })));
		/** 根清单是否真实变化（首挂载恒 true） */
		const rootsChanged = rootsSig !== rootsSigRef.current;
		rootsSigRef.current = rootsSig;
		if (rootsChanged) {
			// info 根清单变化即重算行：新增根先出根行，移除根立即清理（不能只依赖后续目录拉取的 bump）
			bumpVersion();
			// info 单根工作区是否自动展开由 explorer.expandSingleFolderWorkspaces 决定；多根沿用原行为
			const expandRoots =
				rootSpecs.length > 1 ? true : paramsRef.current.expandSingleFolderWorkspaces !== false;
			applyExpanded((prev) => {
				/** 是否有新增展开 */
				let changed = false;
				/** 合并集合 */
				const next = new Set(prev);
				rootSpecs.forEach((r) => {
					if (r.exists && expandRoots && !next.has(`${r.rootKey}:`)) {
						next.add(`${r.rootKey}:`);
						changed = true;
					}
				});
				return changed ? next : prev;
			});
		}
		void (async () => {
			// 挂载/根清单变化：拉取 exists 且未加载的根
			for (const r of rootSpecs) {
				if (cancelled) {
					return;
				}
				if (!r.exists) {
					continue;
				}
				const node = model.getNode(r.rootKey, '');
				if (node && !node.loaded) {
					await fetchDir(r.rootKey, '');
				}
			}
			// 根清单变化且根目录已就绪：触发展开态恢复加载器补齐持久化展开目录的子项
			// info 仅在根清单真实变化时 bump：避免每次渲染的新数组引用触发无休止重跑
			if (rootsChanged && !cancelled) {
				bumpRestoreEpoch();
			}
			// fsEpoch 变化：重拉全部已加载目录（loadDir diff 复用同名同 kind 节点引用）
			if (fsEpoch !== lastEpochRef.current) {
				lastEpochRef.current = fsEpoch;
				for (const d of model.getLoadedDirs()) {
					if (cancelled) {
						return;
					}
					await fetchDir(d.rootKey, d.rel);
				}
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [rootsSig, fsEpoch, applyExpanded, fetchDir, bumpVersion, bumpRestoreEpoch]);

	// reveal 定位：逐级懒加载祖先链 → 祖先入 expanded → 目标行选中（VS Code revealAndSelect 语义）
	useEffect(() => {
		if (!revealTarget || !revealTarget.rel) {
			return;
		}
		const revealExclude = paramsRef.current.autoRevealExclude ?? DEFAULT_AUTO_REVEAL_EXCLUDE;
		if (isPathOrAncestorExcluded(revealTarget.rel, revealExclude)) {
			return;
		}
		/** 竞态标记 */
		let cancelled = false;
		void (async () => {
			const model = modelRef.current;
			if (!model) {
				return;
			}
			const { rootKey, rel } = revealTarget;
			// 父目录链（含根 ''）
			const segs = rel.split('/').filter(Boolean);
			/** 祖先目录 rel 链 */
			const parentRels: string[] = [''];
			for (let i = 1; i < segs.length; i++) {
				parentRels.push(segs.slice(0, i).join('/'));
			}
			// 逐级懒加载（祖先链必须可展开）
			for (const pr of parentRels) {
				if (cancelled) {
					return;
				}
				await ensureDirLoaded(rootKey, pr);
			}
			if (cancelled) {
				return;
			}
			// 祖先链加入展开集合（非根）
			const merged = new Set(expandedRef.current);
			parentRels.forEach((pr) => {
				if (pr) {
					merged.add(`${rootKey}:${pr}`);
				}
			});
			if (merged.size !== expandedRef.current.size) {
				applyExpanded(() => merged);
			}
			// 目标定位选中（压缩链匹配：目标可能是链中段节点；按归属根限定，防跨根同名 rel 误选）
			const nextRows = flattenRows(model, { expanded: merged, order: 'default' });
			const hit = nextRows.find(
				(r) => r.node.rootKey === rootKey && (r.node.rel === rel || r.trail.some((n) => n.rel === rel)),
			);
			if (hit) {
				setSelection({ focusKey: hit.key, selected: new Set([hit.key]), anchorKey: hit.key });
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [revealTarget, ensureDirLoaded, applyExpanded]);

	/** 切换目录展开/折叠（展开未加载目录触发懒加载；折叠不请求） */
	const toggleDir = useCallback(
		(rootKey: string, rel: string) => {
			/** 目标展开键 */
			const key = `${rootKey}:${rel}`;
			applyExpanded((prev) => {
				const next = new Set(prev);
				if (next.has(key)) {
					next.delete(key);
				} else {
					next.add(key);
				}
				return next;
			});
			// toggle 后镜像已同步：处于展开态且未加载 → 懒加载
			const node = modelRef.current?.getNode(rootKey, rel);
			if (node && node.kind === 'dir' && !node.loaded && expandedRef.current.has(key)) {
				void ensureDirLoaded(rootKey, rel);
			}
		},
		[applyExpanded, ensureDirLoaded],
	);

	/** 折叠全部 */
	const collapseAll = useCallback(() => applyExpanded(() => new Set<string>()), [applyExpanded]);

	/** 展开目录（幂等：已展开不变；未加载触发懒加载） */
	const expandDir = useCallback(
		(rootKey: string, rel: string) => {
			const key = `${rootKey}:${rel}`;
			applyExpanded((prev) => {
				if (prev.has(key)) {
					return prev;
				}
				const next = new Set(prev);
				next.add(key);
				return next;
			});
			void ensureDirLoaded(rootKey, rel);
		},
		[applyExpanded, ensureDirLoaded],
	);

	/** 切换任意展开键（文件嵌套折叠/展开；无 IO 语义） */
	const toggleExpandedKey = useCallback(
		(key: string) => {
			applyExpanded((prev) => {
				const next = new Set(prev);
				if (next.has(key)) {
					next.delete(key);
				} else {
					next.add(key);
				}
				return next;
			});
		},
		[applyExpanded],
	);

	/** 手动刷新：重拉全部已加载目录 */
	const refresh = useCallback(() => {
		void (async () => {
			const model = modelRef.current;
			if (!model) {
				return;
			}
			for (const d of model.getLoadedDirs()) {
				await fetchDir(d.rootKey, d.rel);
			}
		})();
	}, [fetchDir]);

	// 排序模式切换：切到 modified 时补拉已加载目录的 mtime 元数据（其余模式不读元数据）
	useEffect(() => {
		if (lastSortOrderRef.current === p.sortOrder) {
			return;
		}
		lastSortOrderRef.current = p.sortOrder;
		if (p.sortOrder === 'modified') {
			refresh();
		}
	}, [p.sortOrder, refresh]);

	// files.exclude 变化：重拉已加载目录（隐藏项立即生效）
	useEffect(() => {
		const sig = JSON.stringify(p.filesExcludePatterns ?? []);
		if (sig === lastExcludeSigRef.current) {
			return;
		}
		lastExcludeSigRef.current = sig;
		refresh();
	}, [p.filesExcludePatterns, refresh]);

	// 打开文件集合变化：重拉已加载目录（豁免项出现/消失立即生效）
	useEffect(() => {
		const sig = JSON.stringify(p.visibleRelsByRoot ?? {});
		if (sig === lastVisibleSigRef.current) {
			return;
		}
		lastVisibleSigRef.current = sig;
		refresh();
	}, [p.visibleRelsByRoot, refresh]);

	// .gitignore 置灰开关变化：重拉已加载目录（ignored 标记请求立即生效）
	useEffect(() => {
		const next = p.markGitIgnored !== false;
		if (next === lastMarkGitIgnoredRef.current) {
			return;
		}
		lastMarkGitIgnoredRef.current = next;
		refresh();
	}, [p.markGitIgnored, refresh]);

	/** 可见行（version 作为模型可变结构的重算信号；排序模式参与派生） */
	const model = modelRef.current;
	/** 生效排序模式（未注入回退 default） */
	const sortOrder: ExplorerSortOrder = p.sortOrder ?? 'default';
	/** 生效反转与嵌套配置（缺省关闭） */
	const sortReverse = p.sortReverse === true;
	const compactFolders = p.compactFolders !== false;
	const fileNesting = p.fileNesting;
	/** 字典序偏好（文件比较器使用） */
	const { lexicographic } = useExplorerSortLexicographic();
	/** 有嵌套子项的目录 rel 集合（foldersNestsFiles 排序优先判定） */
	const nestedDirRels = useMemo(() => {
		void version;
		const result = new Set<string>();
		if (!model || !fileNesting?.enabled) {
			return result;
		}
		/** 递归扫描已加载目录，标记含嵌套子项的目录 */
		const walk = (node: ExplorerNode) => {
			if (node.kind !== 'dir' || !node.children) {
				return;
			}
			if (nestSiblings(node.children, fileNesting.patterns).some((entry) => entry.nested.length > 0)) {
				result.add(node.rel);
			}
			node.children.forEach(walk);
		};
		model.getRoots().forEach(walk);
		return result;
	}, [model, version, fileNesting]);
	const rows = useMemo(() => {
		void version;
		return model
			? flattenRows(model, {
					expanded,
					order: sortOrder,
					sortReverse,
					compactFolders,
					fileNesting,
					lexicographic,
					hasNestsOf: (rel: string) => nestedDirRels.has(rel),
					bypassNesting: p.bypassNesting === true,
			  })
			: [];
	}, [model, expanded, version, sortOrder, sortReverse, compactFolders, fileNesting, lexicographic, nestedDirRels, p.bypassNesting]);

	/** 目录截断查询（透传模型） */
	const isTruncated = useCallback(
		(rootKey: string, rel: string) => modelRef.current?.isTruncated(rootKey, rel) ?? false,
		[],
	);
	/** 截断目录总数查询（透传模型） */
	const truncatedTotal = useCallback(
		(rootKey: string, rel: string) => modelRef.current?.truncatedTotal(rootKey, rel) ?? 0,
		[],
	);
	/** 目录子项名集合（外部拖入同名冲突预判；未加载返回空集） */
	const childNamesOf = useCallback((rootKey: string, rel: string): ReadonlySet<string> => {
		const node = modelRef.current?.getNode(rootKey, rel);
		return new Set((node?.children ?? []).map((child) => child.name));
	}, []);

	return {
		rows,
		expanded,
		toggleDir,
		collapseAll,
		selection,
		setSelection,
		refresh,
		ensureDirLoaded,
		expandDir,
		toggleExpandedKey,
		inlineEdit,
		isTruncated,
		truncatedTotal,
		rootErrorKeys,
		childNamesOf,
	};
}
