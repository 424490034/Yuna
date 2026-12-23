import { readLocal, writeLocal } from '../utils/localStore';
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { YunaFolder } from '../utils/workspaceFolders';

type Shell = NonNullable<Window['yunaShell']>;

const AGENT_WORKSPACE_ALIASES_KEY = 'yuna:agent-workspace-aliases-v1';
const AGENT_WORKSPACE_HIDDEN_KEY = 'yuna:agent-workspace-hidden-v2';
const AGENT_WORKSPACE_COLLAPSED_KEY = 'yuna:agent-workspace-collapsed-v2';

/** 参考项目增删结果（error 为主进程错误码，供 UI toast 归类提示） */
export type ReferenceActionResult = { ok: boolean; error?: string };

/** 硬拦截事件：被 SA 助手绑定的工作区删除被拒（AppMainWorkspace 监听后弹 toast） */
export const WORKSPACE_BINDING_BLOCKED_EVENT = 'yuna:workspace-binding-blocked';

function readJsonStorage<T>(key: string, fallback: T): T {
	try {
		if (typeof window === 'undefined') return fallback;
		const raw = readLocal(key);
		if (!raw) return fallback;
		return JSON.parse(raw) as T;
	} catch {
		return fallback;
	}
}

function writeJsonStorage(key: string, value: unknown) {
	try {
		writeLocal(key, JSON.stringify(value));
	} catch {
		/* ignore */
	}
}

/** workspace:searchFiles 返回的单条结果 */
export type WorkspaceFileSearchItem = {
	path: string;
	label: string;
	description: string;
	/** 是否命中最近打开（recent 提权） */
	recent?: boolean;
	/** 是否 git 变更文件（git 提权） */
	gitChanged?: boolean;
	/** 匹配高亮区间（label / description，可选） */
	labelHighlights?: { start: number; end: number }[];
	descriptionHighlights?: { start: number; end: number }[];
};

/** 工作区文件搜索结果：条目 + 完整性标记（主/参考项目合并后统一给出） */
export type WorkspaceFileSearchResult = {
	items: WorkspaceFileSearchItem[];
	/** 采样近似：部分候选未参与精确评分，可能遗漏命中；缺省视为精确 */
	approximate?: boolean;
};

/** 快速打开搜索回调签名（渲染层 QuickOpenPalette 与主进程 searchFiles 桥接） */
export type QuickOpenSearchFn = (
	query: string,
	gitChangedPaths: string[],
	limit: number,
	recentPaths: string[],
) => Promise<WorkspaceFileSearchResult>;

/** 最近打开统一条目（目录与工作区文件混排 MRU 序） */
export type RecentWorkspaceEntry = {
	/** 绝对路径（目录或 .yuna-workspace 文件） */
	path: string;
	/** 条目身份：folder=普通目录；workspace=.yuna-workspace 组合工作区文件 */
	kind: 'folder' | 'workspace';
};

/**
 * 管理工作区核心状态：路径、最近列表、别名。
 *
 * ### 文件列表架构（v3 - 完全按需）
 * - `@` 提及：`workspace:searchFiles`（主进程 top-K 搜索，首次触发时用 git ls-files 建索引，~50ms）。
 * - 快速打开等仍可在需要时调用 `ensureWorkspaceFileListLoaded()`，通过 `workspace:listFiles` 拉全量到 `workspaceFileListRef`；
 *   历史消息里的 `@路径` 气泡展示由渲染端启发式解析，不再依赖该列表。
 * - 不再在工作区打开时预热文件索引，完全按需触发，消除启动时的主进程阻塞。
 */
export function useWorkspaceManager(shell: Shell | undefined) {
	const [workspace, setWorkspace] = useState<string | null>(null);
	const [homeRecents, setHomeRecents] = useState<string[]>([]);
	/** 文件菜单「打开最近的文件夹」：与是否打开工作区无关 */
	const [folderRecents, setFolderRecents] = useState<string[]>([]);
	/** 最近打开统一条目（MRU 序，含目录与 .yuna-workspace 文件；供顶部菜单消费） */
	const [recentEntries, setRecentEntries] = useState<RecentWorkspaceEntry[]>([]);
	const [workspaceAliases, setWorkspaceAliases] = useState<Record<string, string>>(() =>
		readJsonStorage<Record<string, string>>(AGENT_WORKSPACE_ALIASES_KEY, {})
	);
	const [hiddenAgentWorkspacePaths, setHiddenAgentWorkspacePaths] = useState<string[]>(() =>
		readJsonStorage<string[]>(AGENT_WORKSPACE_HIDDEN_KEY, [])
	);
	const [collapsedAgentWorkspacePaths, setCollapsedAgentWorkspacePaths] = useState<string[]>(() =>
		readJsonStorage<string[]>(AGENT_WORKSPACE_COLLAPSED_KEY, [])
	);

	// ── 持久化 ────────────────────────────────────────────────────────────────

	useEffect(() => {
		writeJsonStorage(AGENT_WORKSPACE_ALIASES_KEY, workspaceAliases);
	}, [workspaceAliases]);

	useEffect(() => {
		writeJsonStorage(AGENT_WORKSPACE_HIDDEN_KEY, hiddenAgentWorkspacePaths);
	}, [hiddenAgentWorkspacePaths]);

	useEffect(() => {
		writeJsonStorage(AGENT_WORKSPACE_COLLAPSED_KEY, collapsedAgentWorkspacePaths);
	}, [collapsedAgentWorkspacePaths]);

	// ── 多根工作区 folder 状态 ────────────────────────────────────────────────
	const [folders, setFolders] = useState<YunaFolder[]>([]);
	const [foldersVersion, setFoldersVersion] = useState(0);
	// 参考项目增删请求进行中（按钮 loading 防重复提交）
	const [referenceActionBusy, setReferenceActionBusy] = useState(false);

	/** 从主进程刷新 folder 列表（workspace:get；未挂载时清空） */
	const refreshFolders = useCallback(async (): Promise<YunaFolder[]> => {
		if (!shell || !workspace) {
			setFolders([]);
			setFoldersVersion((v) => v + 1);
			return [];
		}
		const r = (await shell.invoke('workspace:get')) as { ok?: boolean; folders?: YunaFolder[] };
		const next = r?.ok && Array.isArray(r.folders) ? r.folders : [];
		setFolders(next);
		setFoldersVersion((v) => v + 1);
		return next;
	}, [shell, workspace]);

	// info 工作区切换时同步刷新 folder 列表（含主项目自身）
	useEffect(() => {
		void refreshFolders();
	}, [refreshFolders]);

	// info 工作区桥（实验性）：folder 变化后把最新投影推送到扩展宿主（未启用 / 未装配时为 no-op）
	useEffect(() => {
		void (async () => {
			try {
				const { syncWorkspaceBridgeFromRpc } = await import('../extensions/extHostRuntime');
				await syncWorkspaceBridgeFromRpc();
			} catch {
				// info 桥未启用或模块加载失败：静默（不影响工作区其它能力）
			}
		})();
	}, [foldersVersion, workspace]);

	/** 最近列表中的 .yuna-workspace 文件条目（组合工作区身份，点击可恢复完整组合） */
	const [workspaceFileRecents, setWorkspaceFileRecents] = useState<string[]>([]);
	/** 主项目 → 参考项目记忆（agent 侧栏树级展示数据源） */
	const [refsByPath, setRefsByPath] = useState<Record<string, string[]>>({});

	/** 拉取最近列表与主项目参考记忆（错误/无 shell 返回 null，由调用方决定兜底行为） */
	const fetchWorkspaceRecents = useCallback(async (): Promise<{
		paths: string[];
		workspaceFiles: string[];
		entries: RecentWorkspaceEntry[];
		refs: Record<string, string[]>;
	} | null> => {
		if (!shell) return null;
		try {
			const r = (await shell.invoke('workspace:listRecents')) as {
				paths?: string[];
				workspaceFiles?: string[];
				recents?: RecentWorkspaceEntry[];
				refsByPath?: Record<string, string[]>;
			};
			return {
				paths: Array.isArray(r.paths) ? r.paths : [],
				workspaceFiles: Array.isArray(r.workspaceFiles) ? r.workspaceFiles : [],
				entries: Array.isArray(r.recents) ? r.recents : [],
				refs:
					r.refsByPath && typeof r.refsByPath === 'object' ? r.refsByPath : {},
			};
		} catch {
			return null;
		}
	}, [shell]);

	/** 刷新最近列表与参考记忆（参考项目增删成功后同步 agent 侧栏，无需切换工作区） */
	const refreshWorkspaceRecents = useCallback(async (): Promise<void> => {
		const state = await fetchWorkspaceRecents();
		if (!state) return;
		setFolderRecents(state.paths);
		setRecentEntries(state.entries);
		setWorkspaceFileRecents(state.workspaceFiles);
		setRefsByPath(state.refs);
	}, [fetchWorkspaceRecents]);

	/** 全局默认工作区兜底是否已尝试（挂载期仅执行一次） */
	const ensureGlobalRootTriedRef = useRef(false);

	// info 参考项目增删广播：任一窗口操作成功后，其它窗口同步刷新根清单与参考记忆
	useEffect(() => {
		const subscribe = shell?.subscribeWorkspaceRefsChanged;
		if (!subscribe) {
			return;
		}
		return subscribe(() => {
			void refreshFolders();
			void refreshWorkspaceRecents();
		});
	}, [shell, refreshFolders, refreshWorkspaceRecents]);

	// info 挂载时兜底全局默认工作区：主进程在窗口未登记且全局无根时写入用户主目录并登记本窗口；
	// info 已显式关闭工作区的窗口由主进程保持空根，不会被强制回填
	useEffect(() => {
		if (!shell || ensureGlobalRootTriedRef.current) return;
		ensureGlobalRootTriedRef.current = true;
		void (async () => {
			try {
				const r = (await shell.invoke('workspace:ensureGlobalRoot')) as {
					ok?: boolean;
					root?: string | null;
				};
				const root = r?.ok && typeof r.root === 'string' && r.root.length > 0 ? r.root : null;
				if (!root) return;
				// info 仅在当前仍为空时写入，避免覆盖并发打开的工作区
				setWorkspace((prev) => prev ?? root);
				await refreshWorkspaceRecents();
			} catch {
				// info 兜底失败不阻断其它工作区能力（保持空态欢迎引导）
			}
		})();
	}, [shell, refreshWorkspaceRecents]);

	/**
	 * 添加参考项目（主进程校验嵌套/去重；成功后刷新 folder 列表）。
	 * mainPath 指定时为历史主项目绑定（不要求当前已挂载工作区）；缺省作用于当前工作区。
	 */
	const addReferenceFolder = useCallback(
		async (absPath: string, mainPath?: string): Promise<ReferenceActionResult> => {
			if (!shell || referenceActionBusy) {
				return { ok: false, error: 'busy' };
			}
			if (!workspace && !mainPath) {
				return { ok: false, error: 'no-workspace' };
			}
			setReferenceActionBusy(true);
			try {
				const args = mainPath ? [absPath, mainPath] : [absPath];
				// info shell.invoke 为变参语义（channel, ...args），必须逐参展开传递；整体传数组会在主进程侧解析为嵌套数组导致路径判空
				const r = (await shell.invoke('workspace:addReference', ...args)) as {
					ok?: boolean;
					error?: string;
				};
				if (r?.ok) {
					await refreshFolders();
					// info 同步刷新参考记忆 refsByPath，agent 侧栏参考树即时反映新增
					await refreshWorkspaceRecents();
					return { ok: true };
				}
				return { ok: false, error: r?.error ?? 'unknown' };
			} catch (e) {
				return { ok: false, error: e instanceof Error ? e.message : String(e) };
			} finally {
				setReferenceActionBusy(false);
			}
		},
		[shell, workspace, referenceActionBusy, refreshFolders, refreshWorkspaceRecents]
	);

	/** 移除参考项目（主项目不可移除；成功后刷新 folder 列表） */
	const removeReferenceFolder = useCallback(
		async (rootKey: string): Promise<ReferenceActionResult> => {
			if (!shell || !workspace || referenceActionBusy) {
				return { ok: false, error: 'busy' };
			}
			setReferenceActionBusy(true);
			try {
				const r = (await shell.invoke('workspace:removeReference', rootKey)) as {
					ok?: boolean;
					error?: string;
				};
				if (r?.ok) {
					await refreshFolders();
					// info 同步刷新参考记忆 refsByPath，agent 侧栏参考树即时反映移除
					await refreshWorkspaceRecents();
					return { ok: true };
				}
				return { ok: false, error: r?.error ?? 'unknown' };
			} catch (e) {
				return { ok: false, error: e instanceof Error ? e.message : String(e) };
			} finally {
				setReferenceActionBusy(false);
			}
		},
		[shell, workspace, referenceActionBusy, refreshFolders, refreshWorkspaceRecents]
	);

	/** 参考项目重排（多根资源管理器拖拽：按 orderedRootKeys 重写参考顺序） */
	const reorderReferences = useCallback(
		async (orderedRootKeys: string[]): Promise<ReferenceActionResult> => {
			if (!shell || !workspace || referenceActionBusy) {
				return { ok: false, error: 'busy' };
			}
			if (orderedRootKeys.length === 0) {
				return { ok: true };
			}
			setReferenceActionBusy(true);
			try {
				const r = (await shell.invoke('workspace:reorderReferences', orderedRootKeys)) as {
					ok?: boolean;
					error?: string;
				};
				if (r?.ok) {
					await refreshFolders();
					await refreshWorkspaceRecents();
					return { ok: true };
				}
				return { ok: false, error: r?.error ?? 'unknown' };
			} catch (e) {
				return { ok: false, error: e instanceof Error ? e.message : String(e) };
			} finally {
				setReferenceActionBusy(false);
			}
		},
		[shell, workspace, referenceActionBusy, refreshFolders, refreshWorkspaceRecents]
	);

	// ── 文件列表（按需拉取）──────────────────────────────────────────────────
	const workspaceFileListRef = useRef<string[]>([]);
	const listLoadPromiseRef = useRef<Promise<string[]> | null>(null);
	const [workspaceFileListVersion, setWorkspaceFileListVersion] = useState(0);

	useEffect(() => {
		workspaceFileListRef.current = [];
		listLoadPromiseRef.current = null;
		setWorkspaceFileListVersion(0);
	}, [workspace]);

	const ensureWorkspaceFileListLoaded = useCallback(async (): Promise<string[]> => {
		if (!shell || !workspace) {
			return [];
		}
		if (workspaceFileListRef.current.length > 0) {
			return workspaceFileListRef.current;
		}
		if (listLoadPromiseRef.current) {
			return listLoadPromiseRef.current;
		}
		const p = (async () => {
			try {
				const r = (await shell.invoke('workspace:listFiles')) as
					| { ok: true; paths: string[] }
					| { ok: false; error?: string };
				const paths = r.ok && Array.isArray(r.paths) ? r.paths : [];
				// info 参考项目跨根聚合：逐根拉取并拼 `rootKey::rel` 前缀（与 searchFiles 参考结果约定一致）；
				// info 失联 folder（exists=false）跳过，不发起无效请求
				const refs = folders.filter((f) => f.kind === 'reference' && f.exists !== false);
				const refResults = await Promise.all(
					refs.map(async (f) => {
						const rr = (await shell.invoke('workspace:listFiles', { rootKey: f.rootKey })) as
							| { ok: true; paths: string[] }
							| { ok: false; error?: string };
						if (!rr?.ok || !Array.isArray(rr.paths)) {
							return [] as string[];
						}
						return rr.paths.map((p) => `${f.rootKey}::${p}`);
					}),
				);
				const merged = [...paths, ...refResults.flat()];
				workspaceFileListRef.current = merged;
				setWorkspaceFileListVersion((v) => v + 1);
				return merged;
			} finally {
				listLoadPromiseRef.current = null;
			}
		})();
		listLoadPromiseRef.current = p;
		return p;
	}, [shell, workspace, folders]);

	// ── 按需搜索 ─────────────────────────────────────────────────────────────

	/**
	 * 按需搜索工作区文件（主项目 + 参考项目聚合；用于 @ 提及与侧栏搜索）。
	 * 参考项目结果的 path 带前缀 `rootKey::rel`（rootKey 内含冒号，双冒号作分隔），
	 * 消费方以 `name • rel` 展示、以带前缀 path 回传 openFile（解析出 rootKey 后路由）。
	 */
	const searchFiles = useCallback(
		async (query: string, gitChangedPaths: string[], limit = 60, recentPaths?: string[]): Promise<WorkspaceFileSearchResult> => {
			if (!shell || !workspace) return { items: [], approximate: false };
			try {
				const r = (await shell.invoke('workspace:searchFiles', { query, gitChangedPaths, limit, recentPaths })) as {
					ok: boolean;
					items: WorkspaceFileSearchItem[];
					approximate?: boolean;
				};
				const mainItems = r.ok ? r.items : [];
				// info 旧版主进程缺少该字段：仅显式 true 视为近似，其余一律按精确处理（向后兼容）
				const mainApproximate = r.ok && r.approximate === true;
				// info 参考项目搜索：逐根评分（沿用主进程同一通道），前缀化合并；参考根不做 recent 提权（recent 属主项目）
				const refs = folders.filter((f) => f.kind === 'reference');
				if (refs.length === 0) {
					return { items: mainItems, approximate: mainApproximate };
				}
				const refResults = await Promise.all(
					refs.map(async (f) => {
						const rr = (await shell.invoke('workspace:searchFiles', {
							query,
							limit: Math.max(10, Math.floor(limit / 3)),
							rootKey: f.rootKey,
						})) as { ok: boolean; items: WorkspaceFileSearchItem[]; approximate?: boolean };
						if (!rr?.ok) {
							return { items: [] as WorkspaceFileSearchItem[], approximate: false };
						}
						return {
							approximate: rr.approximate === true,
							items: rr.items.map((item) => ({
								...item,
								path: `${f.rootKey}::${item.path}`,
								label: item.label,
								description: `${f.name} • ${item.path}`,
								// info 参考条目 description 被拼接项目名前缀，原 description 高亮区间失效，仅保留 label 高亮
								descriptionHighlights: undefined,
							})),
						};
					}),
				);
				// info 多结果组统一聚合为一个完整性标记：任一组近似即整体近似，消费方只提示一次
				return {
					items: [...mainItems, ...refResults.flatMap((group) => group.items)],
					approximate: mainApproximate || refResults.some((group) => group.approximate),
				};
			} catch {
				return { items: [], approximate: false };
			}
		},
		[shell, workspace, folders]
	);

	// ── 最近工作区 ────────────────────────────────────────────────────────────

	// info 工作区切换时重拉最近列表与参考记忆（agent 侧栏数据源）
	useEffect(() => {
		if (!shell) {
			setHomeRecents([]);
			setFolderRecents([]);
			setRecentEntries([]);
			setWorkspaceFileRecents([]);
			setRefsByPath({});
			return;
		}
		if (workspace) setHomeRecents([]);
		let cancelled = false;
		void (async () => {
			const state = await fetchWorkspaceRecents();
			if (cancelled) return;
			if (!state) {
				setHomeRecents([]);
				setFolderRecents([]);
				setRecentEntries([]);
				setWorkspaceFileRecents([]);
				setRefsByPath({});
				return;
			}
			if (!workspace) setHomeRecents(state.paths);
			setFolderRecents(state.paths);
			setRecentEntries(state.entries);
			setWorkspaceFileRecents(state.workspaceFiles);
			setRefsByPath(state.refs);
		})();
		return () => {
			cancelled = true;
		};
	}, [shell, workspace, fetchWorkspaceRecents]);

	/** 清空最近打开列表（顶部菜单「清除最近打开」入口） */
	const clearRecents = useCallback(async (): Promise<boolean> => {
		if (!shell) return false;
		try {
			const r = (await shell.invoke('workspace:clearRecents')) as { ok?: boolean };
			if (r?.ok) {
				setRecentEntries([]);
				setFolderRecents([]);
				setWorkspaceFileRecents([]);
				setHomeRecents([]);
				return true;
			}
			return false;
		} catch {
			return false;
		}
	}, [shell]);

/** 从最近列表移除单条（目录或工作区文件路径精确匹配）；被 SA 助手绑定时硬拦截并通知 */
const removeRecentByPath = useCallback(
	(target: string): void => {
		if (!shell) return;
		void (async () => {
			try {
				const r = (await shell.invoke('workspace:removeRecent', target)) as {
					ok?: boolean;
					error?: string;
					bots?: string[];
				};
				if (r?.ok === false && r.error === 'bound-by-bots') {
					// info 硬拦截：先在 Super Agent 里解绑才能移除；本地列表不动（服务端为准）
					window.dispatchEvent(
						new CustomEvent(WORKSPACE_BINDING_BLOCKED_EVENT, {
							detail: { path: target, bots: r.bots || [] },
						})
					);
					return;
				}
			} catch {
				// info 主进程移除失败不打断 UI（下次拉取会以持久层为准）
			}
			setRecentEntries((prev) => prev.filter((e) => e.path !== target));
			setFolderRecents((prev) => prev.filter((p) => p !== target));
			setWorkspaceFileRecents((prev) => prev.filter((p) => p !== target));
			setHomeRecents((prev) => prev.filter((p) => p !== target));
		})();
	},
	[shell],
);

	return {
		workspace,
		setWorkspace,
		/** 多根 folder 列表（主项目在前 + 参考项目；随工作区切换与增删刷新） */
		folders,
		/** folders 变更序号（依赖此列表的 UI 重读信号） */
		foldersVersion,
		/** 主动刷新 folder 列表 */
		refreshFolders,
		/** 主动刷新最近列表与参考项目记忆（agent 侧栏刷新按钮数据源） */
		refreshWorkspaceRecents,
		/** 添加参考项目（请求期间 busy） */
		addReferenceFolder,
		/** 移除参考项目（请求期间 busy） */
		removeReferenceFolder,
		/** 参考项目重排（多根资源管理器拖拽） */
		reorderReferences,
		/** 参考项目增删请求进行中 */
		referenceActionBusy,
		workspaceFileListRef: workspaceFileListRef as MutableRefObject<string[]>,
		/** 在 `workspaceFileListRef` 更新后递增，供依赖全量列表的 UI（如快速打开）重读 ref */
		workspaceFileListVersion,
		/** 首次需要全量路径时调用（幂等、并发合并） */
		ensureWorkspaceFileListLoaded,
		/** 按需搜索工作区文件（IPC，主进程侧过滤）；用于 @ 提及 */
		searchFiles,
		homeRecents,
		setHomeRecents,
		folderRecents,
		setFolderRecents,
		/** 最近打开统一条目（MRU 序，目录与工作区文件混排；供顶部菜单消费） */
		recentEntries,
		/** 清空最近打开列表 */
		clearRecents,
		/** 移除最近列表单条 */
		removeRecentByPath,
		/** 最近列表中的 .yuna-workspace 文件条目 */
		workspaceFileRecents,
		/** 主项目 → 参考项目记忆（agent 侧栏树级展示） */
		refsByPath,
		workspaceAliases,
		setWorkspaceAliases,
		hiddenAgentWorkspacePaths,
		setHiddenAgentWorkspacePaths,
		collapsedAgentWorkspacePaths,
		setCollapsedAgentWorkspacePaths,
	};
}
