import { useCallback, useEffect, useLayoutEffect, useRef, useState, startTransition } from 'react';
import {
	type ChatMessage,
	type ThreadInfo,
	applyThreadRowsPreservingDetails,
	adoptPersistedMessageIds,
	chatMessagesListEqual,
	mergeThreadDetailRows,
	normalizeThreadRow,
	threadInfoListEqual,
	threadListVersions,
} from '../types/threadTypes';
import { incomingMissesUnsentFailedRound } from './threadProjectionGuards';
import {
	mergeThreadListIncremental,
	mergeThreadVersions,
	planThreadDetailHints,
	replaceThreadVersions,
	type ThreadVersionHint,
} from './threadListVersionState';
import { normWorkspaceRootKey } from '../utils/workspaceRootKey';
import type { LiveTurnSnapshot } from '../../../../../../../shared/ide/liveTurn';
import { debugLog } from '../utils/debugLog';
import { isDevEnv } from '../components/panel/devEnv';
import { resolveEffectiveCurrentId } from '../utils/threadFocusOwnership';
import { scheduleThreadOrderCommit, sortThreadRows } from '../utils/threadListOrder';

type Shell = NonNullable<Window['yunaShell']>;

type RefreshThreadsOptions = {
	shouldApply?: () => boolean;
};

/** 线程列表 RPC 响应（版本字段为增量协议扩展，旧服务端缺省时走全量语义） */
type ThreadListRpcResult = {
	threads?: ThreadInfo[];
	currentId?: string | null;
	listVersion?: string;
	versions?: Record<string, string>;
	incremental?: boolean;
	order?: string[];
	removedIds?: string[];
};

export type ThreadDirectoryPhase = 'idle' | 'loading' | 'ready' | 'error';

export type ThreadMessageLoadState = {
	threadId: string | null;
	phase: 'idle' | 'loading' | 'ready' | 'error';
};

/** 当前消息请求只有在成功完成后才能证明会话为空，加载或失败都不能触发首次引导。 */
export function isKnownBlankThread(
	currentId: string | null,
	messageLoad: ThreadMessageLoadState,
	messages: readonly ChatMessage[],
): boolean {
	return currentId === null
		|| (messageLoad.threadId === currentId && messageLoad.phase === 'ready' && messages.length === 0);
}

type ThreadStateSnapshot = {
	threads: ThreadInfo[];
	currentId: string | null;
	messages: ChatMessage[];
	messagesThreadId: string | null;
	threadNavigation: { history: string[]; index: number };
};

function workspaceSnapshotKey(root: string | null | undefined): string | null {
	const raw = String(root ?? '').trim();
	return raw ? normWorkspaceRootKey(raw) : null;
}

/** 仅在侧栏真实展示字段均相同时复用旧引用，避免标题/摘要/diff 统计更新被吞掉。 */
function sameSidebarThreadsByPath(
	prev: Record<string, ThreadInfo[]>,
	next: Record<string, ThreadInfo[]>
): boolean {
	const nk = Object.keys(next);
	if (Object.keys(prev).length !== nk.length) {
		return false;
	}
	for (const k of nk) {
		const a = prev[k];
		const b = next[k];
		if (!a || !threadInfoListEqual(a, b)) {
			return false;
		}
	}
	return true;
}

/**
 * startTransition 里 setMsgState 只完成调度时，若 loadMessages 的 Promise 立刻 resolve，
 * 外层 await 返回后 messagesRef / messagesThreadIdRef 仍是上一帧——onSelectThread 会误判需重复拉消息。
 * microtask + 双 rAF 与现有 toPaint 日志节奏一致，让 transition 有机会先提交再结束 await。
 */
function awaitTransitionPaintCommitted(): Promise<void> {
	return new Promise((resolve) => {
		// info 完成标记幂等：rAF 与超时兜底只允许一次 resolve
		let settled = false;
		const finish = (): void => {
			if (settled) {
				return;
			}
			settled = true;
			resolve();
		};
		// info 窗口不可见/被遮挡时 rAF 可能长期不触发，超时兜底防调用方永久挂起
		setTimeout(finish, 1_000);
		queueMicrotask(() => {
			if (typeof requestAnimationFrame !== 'function') {
				finish();
				return;
			}
			requestAnimationFrame(() => {
				requestAnimationFrame(finish);
			});
		});
	});
}

function isPersistedAssistantErrorLine(content: string): boolean {
	return content.startsWith('错误：') || content.startsWith('Error: ');
}

function incomingMissesOnlyTrailingAssistantError(prev: ChatMessage[], incoming: ChatMessage[]): boolean {
	if (prev.length !== incoming.length + 1 || prev.length === 0) {
		return false;
	}
	const last = prev[prev.length - 1];
	if (!last || last.role !== 'assistant' || !isPersistedAssistantErrorLine(last.content)) {
		return false;
	}
	for (let i = 0; i < incoming.length; i++) {
		const a = prev[i];
		const b = incoming[i];
		if (!a || !b || a.role !== b.role || a.content !== b.content) {
			return false;
		}
	}
	return true;
}


/** loadMessages 可选行为（终态终答守卫等） */
export type LoadMessagesOptions = {
	/**
	 * done 终态刷新专用：incoming 恰好缺失 prev 尾部的正常终答时保留 prev，
	 * 防止落库写队列时序导致的旧转录把刚追加的终答覆盖为空白（切出切回才恢复）。
	 * 仅 done 路径携带；rewind/压缩等真实截短不带该标记，不受影响。
	 */
	preserveTrailingFinal?: boolean;
};

/**
 * 判定 incoming 是否恰好缺失 prev 尾部的正常终答：
 * 长度恰差 1、前缀全等（chatMessagesListEqual）、尾部为非失败且非空的 assistant。
 */
function incomingMissesTrailingFinalAssistant(
	prev: ChatMessage[],
	incoming: ChatMessage[],
): boolean {
	if (prev.length !== incoming.length + 1 || prev.length === 0) {
		return false;
	}
	const last = prev[prev.length - 1];
	if (!last || last.role !== 'assistant' || last.status === 'failed') {
		return false;
	}
	// info 空终答无保留价值（真实截短/空轮丢弃场景走正常替换）
	if (typeof last.content === 'string' && last.content.trim() === '') {
		return false;
	}
	return chatMessagesListEqual(prev.slice(0, -1), incoming, { ignoreId: true });
}

/**
 * 保留本地消息时同步落库 id：乐观消息本身无 id，保留守卫若原样返回 prev，
 * 内联重发会因缺少稳定锚点而无法编辑；此处仅回填前缀匹配项的 id。
 */
function keepPrevWithPersistedIds(
	prev: { messages: ChatMessage[]; threadId: string | null },
	incoming: ChatMessage[],
	threadId: string,
): { messages: ChatMessage[]; threadId: string | null } {
	const messages = adoptPersistedMessageIds(prev.messages, incoming);
	return messages === prev.messages ? prev : { messages, threadId };
}

/**
 * 管理线程列表、当前线程、消息及导航历史。
 * 暴露 resetThreadState() 供切换工作区时统一清空。
 */
export function useThreads(
	shell: Shell | undefined,
	options?: { scopeRoot?: string }
) {
	// info 显式工作区作用域（嵌入抽屉传入：列表/新建均按该根过滤，不依赖窗口根）
	const scoped = options !== undefined;
	const scopeRoot = options?.scopeRoot?.trim() ?? '';
	const [threads, setThreads] = useState<ThreadInfo[]>([]);
	/** 目录加载状态由当前请求代次维护，旧代次响应不得结算新作用域。 */
	const [threadDirectoryPhase, setThreadDirectoryPhase] = useState<ThreadDirectoryPhase>('idle');
	const threadsRef = useRef<ThreadInfo[]>([]);
	threadsRef.current = threads;
	const [threadSearch, setThreadSearch] = useState('');
	const [currentId, setCurrentId] = useState<string | null>(null);
	const currentIdRef = useRef<string | null>(null);
	currentIdRef.current = currentId;

	const [editingThreadId, setEditingThreadId] = useState<string | null>(null);
	const [editingThreadTitleDraft, setEditingThreadTitleDraft] = useState('');
	const threadTitleDraftRef = useRef('');
	const threadTitleInputRef = useRef<HTMLInputElement>(null);

	const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
	const confirmDeleteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	/** 线程历史分页态（每线程：是否还有更早消息 + 向前翻页游标 + 服务端总数） */
	const [threadPagingState, setThreadPagingState] = useState<
		ReadonlyMap<string, { hasMore: boolean; cursor: string | null; total: number }>
	>(new Map());
	const [msgState, setMsgState] = useState<{ messages: ChatMessage[]; threadId: string | null }>({
		messages: [],
		threadId: null,
	});
	const messages = msgState.messages;
	const messagesThreadId = msgState.threadId;
	const msgStateRef = useRef(msgState);
	msgStateRef.current = msgState;
	const messagesRef = useRef(messages);
	messagesRef.current = messages;
	/** 当前线程消息来源的完成态；空数组只有在本状态为 ready 时才代表已确认空会话。 */
	const [messageLoadState, setMessageLoadState] = useState<ThreadMessageLoadState>({
		threadId: null,
		phase: 'idle',
	});
	const messageLoadStateRef = useRef(messageLoadState);
	messageLoadStateRef.current = messageLoadState;

	/** Agent 侧栏：按工作区根路径归一化键索引的线程摘要（非当前工作区不经过 threads:list） */
	const [sidebarThreadsByPathKey, setSidebarThreadsByPathKey] = useState<Record<string, ThreadInfo[]>>({});
	const sidebarThreadsByPathKeyRef = useRef<Record<string, ThreadInfo[]>>({});
	sidebarThreadsByPathKeyRef.current = sidebarThreadsByPathKey;
	const sidebarFetchGenRef = useRef(0);

	const [resendFromUserIndex, setResendFromUserIndex] = useState<number | null>(null);
	const resendIdxRef = useRef<number | null>(null);
	resendIdxRef.current = resendFromUserIndex;
	/** 编辑重发的稳定消息 id（与索引同时设置；后端优先按 id 定位） */
	const [resendMessageId, setResendMessageId] = useState<string | null>(null);
	const resendMessageIdRef = useRef<string | null>(null);
	resendMessageIdRef.current = resendMessageId;

	const [threadNavigation, setThreadNavigation] = useState<{ history: string[]; index: number }>({
		history: [],
		index: -1,
	});
	const threadNavigationRef = useRef(threadNavigation);
	threadNavigationRef.current = threadNavigation;
	const skipThreadNavigationRecordRef = useRef(false);
	const workspaceSnapshotsRef = useRef<Map<string, ThreadStateSnapshot>>(new Map());
	const threadListFetchGenRef = useRef(0);
	/** 已应用的线程行版本（id → 稳定版本；同版本不发详情、不重建行） */
	const threadRowVersionsRef = useRef<Record<string, string>>({});
	/** 已回填详情的行版本（与行版本一致时详情可跳过） */
	const threadDetailVersionsRef = useRef<Record<string, string>>({});
	/** 最近一次完整应用的列表版本（相同则整表跳过重建） */
	const appliedListVersionRef = useRef<string | null>(null);
	/** 下次刷新是否强制全量校准（首屏/切工作区/重连失败后置真） */
	const needsFullCalibrationRef = useRef(true);
	/** 上次拉取的作用域根（变化视为切窗口/切工作区） */
	const lastScopeRootRef = useRef<string | null>(null);
	/** agent 侧栏各工作区最近快照版本（相同则跳过重建） */
	const sidebarListVersionsRef = useRef<Record<string, string>>({});
	/** 待执行的空闲排序任务取消函数 */
	const threadOrderCancelRef = useRef<(() => void) | null>(null);

	/** 取消待执行的空闲排序（重置/恢复工作区前调用，避免旧列表被延迟覆盖） */
	const cancelPendingThreadOrder = useCallback(() => {
		threadOrderCancelRef.current?.();
		threadOrderCancelRef.current = null;
	}, []);

	/** 清空线程列表版本状态：下次刷新走全量校准（切工作区/恢复快照/传输失败） */
	const resetThreadListVersions = useCallback(() => {
		threadRowVersionsRef.current = {};
		threadDetailVersionsRef.current = {};
		appliedListVersionRef.current = null;
		needsFullCalibrationRef.current = true;
		sidebarListVersionsRef.current = {};
	}, []);

	/**
	 * 空闲期提交稳定排序：交互期间不抢占主线程，刷新风暴只提交最后一次；
	 * 顺序未变化时复用原数组引用，避免无意义重渲染。
	 */
	const scheduleStableThreadOrder = useCallback(() => {
		cancelPendingThreadOrder();
		threadOrderCancelRef.current = scheduleThreadOrderCommit(() => {
			threadOrderCancelRef.current = null;
			startTransition(() => {
				setThreads((prev) => sortThreadRows(prev));
			});
		});
	}, [cancelPendingThreadOrder]);

	// 卸载时取消未执行的排序任务（ref 读取，避免 effect 依赖 useCallback 反复重跑）
	const cancelThreadOrderRef = useRef(cancelPendingThreadOrder);
	cancelThreadOrderRef.current = cancelPendingThreadOrder;
	useEffect(() => {
		return () => cancelThreadOrderRef.current();
	}, []);

	// currentId 变化时更新导航历史
	// 用 useLayoutEffect 而非 useEffect：commit 后立即同步执行，setState 触发的重渲在同一帧内
	// 完成，避免 useEffect 异步调度导致多出一个可见的 paint 周期。
	useLayoutEffect(() => {
		if (!currentId) return;
		if (skipThreadNavigationRecordRef.current) {
			skipThreadNavigationRecordRef.current = false;
			return;
		}
		setThreadNavigation((prev) => {
			const base = prev.index >= 0 ? prev.history.slice(0, prev.index + 1) : [];
			if (base[base.length - 1] === currentId) return prev;
			const history = [...base, currentId].slice(-40);
			return { history, index: history.length - 1 };
		});
	}, [currentId]);

	// ── 操作 ──────────────────────────────────────────────────────────────────

	const refreshThreads = useCallback(async (options?: RefreshThreadsOptions) => {
		if (!shell) return null;
		// info 抽屉作用域尚未解析（首帧从 URL/RPC 取工作区）时不拉全局列表，避免短暂串区
		if (scoped && !scopeRoot) return null;
		// info 切窗口/切工作区视为新快照：清空版本状态，本次拉取走全量校准
		if (lastScopeRootRef.current !== scopeRoot) {
			lastScopeRootRef.current = scopeRoot;
			resetThreadListVersions();
		}
		const gen = ++threadListFetchGenRef.current;
		setThreadDirectoryPhase('loading');
		const shouldApply = () => gen === threadListFetchGenRef.current && (!options?.shouldApply || options.shouldApply());
		const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
		const fullCalibration = needsFullCalibrationRef.current;
		// info 全量校准不带已知版本；增量只回传已应用版本供服务端比对
		const knownHints: ThreadVersionHint[] | null = fullCalibration
			? null
			: Object.entries(threadRowVersionsRef.current)
					.filter(([, version]) => !!version)
					.map(([id, version]) => ({ id, version }));
		const listArgs: unknown[] = [];
		if (scopeRoot) {
			listArgs.push(scopeRoot);
		}
		if (knownHints && knownHints.length > 0) {
			listArgs.push(knownHints);
		}
		let r: ThreadListRpcResult;
		try {
			r = (await shell.invoke(
				scopeRoot ? 'threads:listLightScoped' : 'threads:listLight',
				...listArgs,
			)) as ThreadListRpcResult;
		} catch (err) {
			// info 传输失败（重连窗口期）：丢弃版本，下一次刷新强制全量校准
			resetThreadListVersions();
			if (gen === threadListFetchGenRef.current) {
				setThreadDirectoryPhase('error');
			}
			throw err;
		}
		if (!shouldApply()) {
			if (t0 && typeof performance !== 'undefined') {
				debugLog(`[perf] refreshThreads: stale skipped after ${(performance.now() - t0).toFixed(1)}ms`);
			}
			return currentIdRef.current;
		}
		setThreadDirectoryPhase('ready');
		const lightRows = r.threads ?? [];
		const incremental = r.incremental === true && Array.isArray(r.order);
		const sameListVersion =
			typeof r.listVersion === 'string' &&
			appliedListVersionRef.current === r.listVersion &&
			!fullCalibration;
		if (!sameListVersion) {
			if (incremental) {
				const order = r.order ?? [];
				const removedIds = r.removedIds ?? [];
				startTransition(() =>
					setThreads((prev) => mergeThreadListIncremental(prev, lightRows, order, removedIds))
				);
				threadRowVersionsRef.current = mergeThreadVersions(
					threadRowVersionsRef.current,
					r.versions ?? {},
					removedIds,
				);
				threadDetailVersionsRef.current = mergeThreadVersions(
					threadDetailVersionsRef.current,
					{},
					removedIds,
				);
			} else {
				// info 全量快照：整表校准，详情版本按存活线程裁剪
				startTransition(() =>
					setThreads((prev) => applyThreadRowsPreservingDetails(prev, lightRows))
				);
				threadRowVersionsRef.current = r.versions
					? replaceThreadVersions(r.versions)
					: {};
				const liveIds = new Set(lightRows.map((row) => row.id));
				const staleDetailIds = Object.keys(threadDetailVersionsRef.current).filter(
					(id) => !liveIds.has(id),
				);
				if (staleDetailIds.length > 0) {
					threadDetailVersionsRef.current = mergeThreadVersions(
						threadDetailVersionsRef.current,
						{},
						staleDetailIds,
					);
				}
			}
			appliedListVersionRef.current = typeof r.listVersion === 'string' ? r.listVersion : null;
		}
		needsFullCalibrationRef.current = false;
		// info 焦点归属裁决：本地已有有效焦点时不被服务端回退值夺权（多窗口串台防线）；
		// info 显式作用域不读取服务端窗口焦点（四入口共享同一窗口，焦点各自本地维护）
		const focusRows: ReadonlyArray<{ id: string }> =
			incremental && r.order
				? r.order.map((id) => ({ id }))
				: sameListVersion
					? threadsRef.current
					: lightRows;
		let effectiveId = resolveEffectiveCurrentId(
			currentIdRef.current,
			scopeRoot ? null : (r.currentId ?? null),
			focusRows
		);
		// info 本窗口尚无有效焦点（首次打开 / 切走工作区）时取列表首个会话：
		// info 临时窗口把归属写进服务端；显式作用域仅落在本地，避免污染窗口焦点
		if (!effectiveId && focusRows.length > 0) {
			effectiveId = focusRows[0]!.id;
			if (!scopeRoot) {
				void Promise.resolve(shell.invoke('threads:select', effectiveId)).catch((err) => {
					console.warn('[perf] refreshThreads: initial focus select failed', err);
				});
			}
		}
		// setCurrentId 必须紧急（触发 loadMessages effect 和导航历史更新）。
		// setThreads 是侧栏列表，非紧急，用 transition 避免阻塞消息加载路径。
		currentIdRef.current = effectiveId;
		setCurrentId(effectiveId);
		// info 稳定排序延迟到空闲期提交：刷新风暴中列表不反复重排
		scheduleStableThreadOrder();
		if (t0 && typeof performance !== 'undefined') {
			debugLog(`[perf] refreshThreads: light ${(performance.now() - t0).toFixed(1)}ms`);
		}
		const detailIds = Array.isArray(r.order)
			? r.order
			: sameListVersion
				? threadsRef.current.map((row) => row.id)
				: lightRows.map((row) => row.id);
		const detailPlan = planThreadDetailHints(
			detailIds,
			threadRowVersionsRef.current,
			threadDetailVersionsRef.current,
		);
		if (detailPlan.needsFetch) {
			// info 旧服务端无版本时按 updatedAt 兼容；新服务端按版本只回变化行
			const detailHints = detailPlan.versionsKnown
				? detailPlan.hints
				: threadListVersions(lightRows);
			void (async () => {
				const tDetails = typeof performance !== 'undefined' ? performance.now() : 0;
				try {
					const detailResult = (await (scopeRoot
						? shell.invoke('threads:listDetailsScoped', scopeRoot, detailHints)
						: shell.invoke('threads:listDetails', detailHints))) as ThreadListRpcResult;
					if (!shouldApply()) {
						if (tDetails && typeof performance !== 'undefined') {
							debugLog(
								`[perf] refreshThreads: detail stale skipped after ${(performance.now() - tDetails).toFixed(1)}ms`
							);
						}
						return;
					}
					const detailRows = detailResult.threads ?? [];
					startTransition(() =>
						setThreads((prev) => mergeThreadDetailRows(prev, detailRows))
					);
					if (detailResult.versions) {
						threadDetailVersionsRef.current = mergeThreadVersions(
							threadDetailVersionsRef.current,
							detailResult.versions,
						);
					}
					// info 详情回填后再次在空闲期校正顺序（顺序未变时复用原引用）
					scheduleStableThreadOrder();
					if (tDetails && typeof performance !== 'undefined') {
						debugLog(
							`[perf] refreshThreads: details ${(performance.now() - tDetails).toFixed(1)}ms rows=${detailRows.length}`
						);
					}
				} catch (err) {
					console.warn('[perf] refreshThreads: details failed', err);
				}
			})();
		}
		return effectiveId;
	}, [scopeRoot, scoped, shell, scheduleStableThreadOrder, resetThreadListVersions]);

	const refreshAgentSidebarThreads = useCallback(
		async (paths: string[]) => {
			if (!shell) {
				return;
			}
			const gen = ++sidebarFetchGenRef.current;
			if (paths.length === 0) {
				sidebarListVersionsRef.current = {};
				startTransition(() =>
					setSidebarThreadsByPathKey((prev) => (Object.keys(prev).length === 0 ? prev : {}))
				);
				return;
			}
			const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
			const r = (await shell.invoke('threads:listAgentSidebar', paths)) as {
				workspaces?: Array<{
					requestedPath: string;
					resolvedPath: string | null;
					threads: ThreadInfo[];
					listVersion?: string;
				}>;
			};
			if (t0 && typeof performance !== 'undefined') {
				debugLog(`[perf] refreshAgentSidebarThreads: ${(performance.now() - t0).toFixed(1)}ms`);
			}
			if (gen !== sidebarFetchGenRef.current) {
				return;
			}
			const prevByKey = sidebarThreadsByPathKeyRef.current;
			const prevVersions = sidebarListVersionsRef.current;
			const next: Record<string, ThreadInfo[]> = {};
			const nextVersions: Record<string, string> = {};
			let rebuilt = false;
			for (const w of r.workspaces ?? []) {
				const keySource = w.resolvedPath ?? w.requestedPath;
				if (!keySource) {
					continue;
				}
				const key = normWorkspaceRootKey(keySource);
				const listVersion = typeof w.listVersion === 'string' ? w.listVersion : '';
				const prevRows = prevByKey[key];
				// info 同工作区快照版本未变：直接复用旧行数组，跳过归一化与排序
				if (listVersion && prevRows && prevVersions[key] === listVersion) {
					next[key] = prevRows;
				} else {
					// info 每个工作区的侧栏行按稳定全序排好：后端/并发刷新给出的顺序不影响展示
					next[key] = sortThreadRows((w.threads ?? []).map(normalizeThreadRow));
					rebuilt = true;
				}
				if (listVersion) {
					nextVersions[key] = listVersion;
				}
			}
			const prevKeys = Object.keys(prevByKey);
			const nextKeys = Object.keys(next);
			if (prevKeys.length !== nextKeys.length) {
				rebuilt = true;
			}
			sidebarListVersionsRef.current = nextVersions;
			if (!rebuilt) {
				return;
			}
			sidebarThreadsByPathKeyRef.current = next;
			// sidebar 线程列表是非紧急更新；内容未变时保留 state 引用，避免左侧栏 + agentChatPanelProps 链式失效
			startTransition(() =>
				setSidebarThreadsByPathKey((prev) => (sameSidebarThreadsByPath(prev, next) ? prev : next))
			);
		},
		[shell]
	);

	type LoadMessagesInflight = {
		generation: number;
		promise: Promise<void>;
	};

	/** 同一线程并发 loadMessages 时复用同一物理请求；代次隔离重置前遗留的异步结果。 */
	const loadMessagesInflightByIdRef = useRef<Map<string, LoadMessagesInflight>>(new Map());
	const loadMessagesGenerationRef = useRef(0);

	const loadMessages = useCallback(
		async (
			id: string,
			onLoad?: (
				msgs: ChatMessage[],
				threadId: string,
				extra?: {
					teamSession?: unknown;
					teamTurns?: unknown;
					agentSession?: unknown;
					codeCliAcpBinding?: unknown;
					liveTurn?: LiveTurnSnapshot;
				}
			) => void,
			opts?: LoadMessagesOptions,
		) => {
			if (!shell) return;
			const generation = loadMessagesGenerationRef.current;
			let inflight = loadMessagesInflightByIdRef.current.get(id);
			if (!inflight || inflight.generation !== generation) {
				if (currentIdRef.current === id) {
					setMessageLoadState((previous) =>
						previous.threadId === id && previous.phase === 'loading'
							? previous
							: { threadId: id, phase: 'loading' },
					);
				}
				const record: LoadMessagesInflight = { generation, promise: Promise.resolve() };
				record.promise = (async () => {
					const dev = isDevEnv;
					const tIpcStart = dev && typeof performance !== 'undefined' ? performance.now() : 0;
					try {
						// info 首屏按尾部窗口拉取（默认 60 条）：长会话不再全量传输/上屏，
						// info 更早历史经 loadMoreMessages 沿游标增量翻页
						const r = (await shell.invoke('threads:messages', id, {
							mode: 'tail',
							limit: 60,
						})) as {
							ok: boolean;
							messages?: ChatMessage[];
							threadHasMore?: boolean;
							threadNextCursor?: string | null;
							threadTotal?: number;
							teamSession?: unknown;
							teamTurns?: unknown;
							agentSession?: unknown;
							codeCliAcpBinding?: unknown;
							liveTurn?: LiveTurnSnapshot;
						};
						const tIpcEnd = dev && typeof performance !== 'undefined' ? performance.now() : 0;
						if (dev && tIpcStart) {
							debugLog(`[perf] loadMessages: ipc=${(tIpcEnd - tIpcStart).toFixed(1)}ms`);
						}
						if (generation !== loadMessagesGenerationRef.current) {
							return;
						}
						if (r.ok && r.messages) {
							if (currentIdRef.current !== id) {
								if (dev) {
									debugLog(
										`[perf] loadMessages: stale ignored (wanted ${id}, currentId=${currentIdRef.current})`
									);
								}
								return;
							}
							if (dev && typeof performance !== 'undefined') {
								let approxContentChars = 0;
								for (const m of r.messages) {
									if (typeof m.content === 'string') {
										approxContentChars += m.content.length;
									}
								}
								debugLog(
									`[perf] loadMessages: payload messages=${r.messages.length}, approxContentChars=${approxContentChars}`
								);
							}
							// startTransition：消息渲染是非紧急更新，React 可在渲染期间让出主线程给输入事件。
							// onLoad 在同一 transition 内调用，使 messages 与附属快照在同一批次渲染。
							startTransition(() => {
								const incoming = r.messages!;
								setMessageLoadState({ threadId: id, phase: 'ready' });
								// info 记录尾部窗口分页态（all 路径无游标字段 = 无更早历史）
								setThreadPagingState((prev) => {
									const next = new Map(prev);
									next.set(id, {
										hasMore: r.threadHasMore === true,
										cursor: r.threadNextCursor ?? null,
										total: r.threadTotal ?? incoming.length,
									});
									return next;
								});
								setMsgState((prev) => {
									if (prev.threadId === id && chatMessagesListEqual(prev.messages, incoming)) {
										return prev;
									}
									if (
										prev.threadId === id &&
										incomingMissesOnlyTrailingAssistantError(prev.messages, incoming)
									) {
										return keepPrevWithPersistedIds(prev, incoming, id);
									}
									if (
										prev.threadId === id &&
										incomingMissesUnsentFailedRound(prev.messages, incoming)
									) {
										return keepPrevWithPersistedIds(prev, incoming, id);
									}
									if (
										prev.threadId === id &&
										opts?.preserveTrailingFinal &&
										incomingMissesTrailingFinalAssistant(prev.messages, incoming)
									) {
										return keepPrevWithPersistedIds(prev, incoming, id);
									}
									return { messages: incoming, threadId: id };
								});
								onLoad?.(incoming, id, {
									teamSession: r.teamSession,
									teamTurns: r.teamTurns,
									agentSession: r.agentSession,
									codeCliAcpBinding: r.codeCliAcpBinding,
									liveTurn: r.liveTurn,
								});
							});
							await awaitTransitionPaintCommitted();
							return;
						}
						if (currentIdRef.current === id) {
							setMessageLoadState({ threadId: id, phase: 'error' });
						}
					} catch (error) {
						if (generation === loadMessagesGenerationRef.current && currentIdRef.current === id) {
							setMessageLoadState({ threadId: id, phase: 'error' });
						}
						throw error;
					} finally {
						if (loadMessagesInflightByIdRef.current.get(id) === record) {
							loadMessagesInflightByIdRef.current.delete(id);
						}
					}
				})();
				inflight = record;
				loadMessagesInflightByIdRef.current.set(id, record);
			}
			await inflight.promise;
		},
		[shell]
	);
	const cacheThreadStateForWorkspace = useCallback((workspaceRoot: string | null | undefined) => {
		const key = workspaceSnapshotKey(workspaceRoot);
		if (!key) {
			return;
		}
		workspaceSnapshotsRef.current.set(key, {
			threads: threadsRef.current,
			currentId: currentIdRef.current,
			messages: msgStateRef.current.messages,
			messagesThreadId: msgStateRef.current.threadId,
			threadNavigation: threadNavigationRef.current,
		});
	}, []);

	const restoreThreadStateForWorkspace = useCallback((workspaceRoot: string | null | undefined) => {
		const key = workspaceSnapshotKey(workspaceRoot);
		const snapshot = key ? workspaceSnapshotsRef.current.get(key) : null;
		if (!snapshot) {
			return false;
		}
		threadListFetchGenRef.current++;
		// info 取消旧列表的空闲排序，防止延迟任务覆盖恢复出的快照顺序
		cancelPendingThreadOrder();
		// info 恢复的是本地缓存快照：版本状态清空，下一次刷新全量校准
		resetThreadListVersions();
		currentIdRef.current = snapshot.currentId;
		setThreads(snapshot.threads);
		setCurrentId(snapshot.currentId);
		setMsgState({
			messages: snapshot.messages,
			threadId: snapshot.messagesThreadId,
		});
		setThreadDirectoryPhase('ready');
		setMessageLoadState({ threadId: snapshot.messagesThreadId, phase: 'idle' });
		setResendFromUserIndex(null);
		setResendMessageId(null);
		setConfirmDeleteId(null);
		setEditingThreadId(null);
		setEditingThreadTitleDraft('');
		threadTitleDraftRef.current = '';
		setThreadNavigation(snapshot.threadNavigation);
		loadMessagesGenerationRef.current++;
		loadMessagesInflightByIdRef.current.clear();
		return true;
	}, [cancelPendingThreadOrder, resetThreadListVersions]);

	const getCachedThreadsForWorkspace = useCallback((workspaceRoot: string | null | undefined): ThreadInfo[] | null => {
		const key = workspaceSnapshotKey(workspaceRoot);
		const snapshot = key ? workspaceSnapshotsRef.current.get(key) : null;
		return snapshot?.threads ?? null;
	}, []);

	/** 切换/关闭工作区时重置线程域的所有状态 */
	const resetThreadState = useCallback((options?: { keepSidebarThreads?: boolean }) => {
		threadListFetchGenRef.current++;
		// info 取消旧列表的空闲排序，避免切换工作区后迟到任务把列表改回旧内容
		cancelPendingThreadOrder();
		// info 切换/关闭工作区：版本状态清空，重新进入时全量校准
		resetThreadListVersions();
		currentIdRef.current = null;
		setThreads([]);
		setCurrentId(null);
		setMsgState({ messages: [], threadId: null });
		setThreadDirectoryPhase('idle');
		setMessageLoadState({ threadId: null, phase: 'idle' });
		setResendFromUserIndex(null);
		setResendMessageId(null);
		setConfirmDeleteId(null);
		setEditingThreadId(null);
		setEditingThreadTitleDraft('');
		threadTitleDraftRef.current = '';
		setThreadNavigation({ history: [], index: -1 });
		loadMessagesGenerationRef.current++;
		if (!options?.keepSidebarThreads) {
			sidebarFetchGenRef.current++;
			sidebarThreadsByPathKeyRef.current = {};
			setSidebarThreadsByPathKey({});
		}
		loadMessagesInflightByIdRef.current.clear();
	}, [cancelPendingThreadOrder, resetThreadListVersions]);

	/** 向前翻页进行中标记（并发去重：同一游标只发一次请求） */
	const loadMoreInflightRef = useRef<Set<string>>(new Set());

	/**
	 * 向前翻页：沿游标拉取当前线程更早的一页消息并 prepend 上屏。
	 * @param id 线程 id
	 * @returns 是否仍有更早历史（供调用方决定是否继续显示加载入口）
	 */
	const loadMoreMessages = useCallback(
		async (id: string): Promise<boolean> => {
			if (!shell) return false;
			const paging = threadPagingState.get(id);
			if (!paging || !paging.hasMore || !paging.cursor) return false;
			if (loadMoreInflightRef.current.has(id)) return false;
			loadMoreInflightRef.current.add(id);
			try {
				// info head 模式沿游标向后取一页（服务端游标 = 上页窗口首条 id，语义为「取该条之后」）
				const r = (await shell.invoke('threads:messages', id, {
					mode: 'head',
					cursor: paging.cursor,
					limit: 60,
				})) as {
					ok: boolean;
					messages?: ChatMessage[];
					nextCursor?: string | null;
					hasMore?: boolean;
				};
				if (!r.ok || !r.messages || r.messages.length === 0) {
					// info 无更早数据：收敛分页态防止重复请求
					setThreadPagingState((prev) => {
						const next = new Map(prev);
						next.set(id, { ...paging, hasMore: false, cursor: null });
						return next;
					});
					return false;
				}
				const older = r.messages;
				setThreadPagingState((prev) => {
					const next = new Map(prev);
					next.set(id, {
						hasMore: r.hasMore === true,
						cursor: r.nextCursor ?? null,
						total: paging.total,
					});
					return next;
				});
				startTransition(() => {
					setMsgState((prevMsg) => {
						if (prevMsg.threadId !== id) return prevMsg;
						const seen = new Set(prevMsg.messages.map((m) => m.id));
						const fresh = older.filter((m) => !m.id || !seen.has(m.id));
						if (fresh.length === 0) return prevMsg;
						return { messages: [...fresh, ...prevMsg.messages], threadId: id };
					});
				});
				return r.hasMore === true;
			} finally {
				loadMoreInflightRef.current.delete(id);
			}
		},
		[shell, threadPagingState]
	);

	return {
		threads,
		setThreads,
		threadSearch,
		setThreadSearch,
		currentId,
		setCurrentId,
		currentIdRef,
		editingThreadId,
		setEditingThreadId,
		editingThreadTitleDraft,
		setEditingThreadTitleDraft,
		threadTitleDraftRef,
		threadTitleInputRef,
		confirmDeleteId,
		setConfirmDeleteId,
		confirmDeleteTimerRef,
		messages,
		setMessages: (msgs: ChatMessage[] | ((prev: ChatMessage[]) => ChatMessage[])) => {
			setMsgState((prev) => ({
				...prev,
				messages: typeof msgs === 'function' ? msgs(prev.messages) : msgs,
			}));
		},
		messagesRef,
		messagesThreadId,
		threadDirectoryPhase,
		messageLoadState,
		setMessagesThreadId: (id: string | null | ((prev: string | null) => string | null)) => {
			setMsgState((prev) => ({
				...prev,
				threadId: typeof id === 'function' ? id(prev.threadId) : id,
			}));
			setMessageLoadState({ threadId: null, phase: 'idle' });
		},
		resendFromUserIndex,
		setResendFromUserIndex,
		resendIdxRef,
		resendMessageId,
		setResendMessageId,
		resendMessageIdRef,
		threadNavigation,
		setThreadNavigation,
		skipThreadNavigationRecordRef,
		refreshThreads,
		refreshAgentSidebarThreads,
		sidebarThreadsByPathKey,
		loadMessages,
		loadMoreMessages,
		threadPaging: threadPagingState,
		cacheThreadStateForWorkspace,
		restoreThreadStateForWorkspace,
		getCachedThreadsForWorkspace,
		resetThreadState,
	};
}
