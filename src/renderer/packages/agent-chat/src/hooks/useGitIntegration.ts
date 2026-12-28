import { useCallback, useEffect, useMemo, useRef, useState, startTransition } from 'react';
import { useI18n } from '../i18n';
import { useScmViewPrefs } from './useScmViewPrefs';
import { normalizeWorkspaceRelPathForMatch } from '../utils/agentFileChangesFromGit';
import { deriveGitStatusView, type GitStatusEntryLike } from '../utils/gitStatusView';
import type { GitPathStatusMap } from '../explorer/types';

type Shell = NonNullable<Window['yunaShell']>;
type DiffPreview = { diff: string; isBinary: boolean; additions: number; deletions: number };

type StatusOk = {
	ok: true;
	branch: string;
	lines: string[];
	pathStatus: GitPathStatusMap;
	changedPaths: string[];
	/** porcelain v1 分区：暂存区变更（SCM staged 分组） */
	stagedRels?: string[];
	/** porcelain v1 分区：工作区变更（不含 untracked；SCM unstaged 分组） */
	unstagedRels?: string[];
	/** porcelain v1 分区：未跟踪变更（SCM untracked 独立分组） */
	untrackedRels?: string[];
	/** porcelain v1 分区：合并冲突文件 */
	conflictRels?: string[];
	/** 条目数超过 statusLimit 时为真（渲染层提示仅展示前 N 条） */
	truncated?: boolean;
	/** 被截断丢弃的条目数 */
	truncatedCount?: number;
};

type StatusFail = { ok: false; error?: string };
type BranchListOk = { ok: true; branches: string[]; current: string };
type BranchListFail = { ok: false; error?: string };
type SyncOk = { ok?: boolean; branch?: string; hasUpstream?: boolean; ahead?: number; behind?: number };

/** 聚合 status 响应（git:statusAggregate；瘦身形态：entries + 分区 + 分支/同步/操作状态） */
type AggregateOk = {
  ok: true;
  aggregated: true;
  isRepo?: boolean;
  branch?: string;
  sync?: SyncOk;
  branches?: string[];
  currentBranch?: string;
  repoState?: string;
  entries?: GitStatusEntryLike[];
  stagedRels?: string[];
  unstagedRels?: string[];
  untrackedRels?: string[];
  conflictRels?: string[];
  truncated?: boolean;
  truncatedCount?: number;
};

/** 聚合 status 失败响应（仍带 aggregated 标记，避免渲染层误回退到旧接口） */
type AggregateFail = { ok: false; aggregated: true; error?: string; isRepo?: boolean; reason?: string };
type AggregateResp = AggregateOk | AggregateFail;

/** git 状态刷新选项 */
export interface RefreshGitOptions {
	/** 跳过快照门禁强制重拉（手动刷新/写操作收尾必须拿到最新状态） */
	force?: boolean;
}

/** 主项目/参考根与上游的领先·落后（incoming/outgoing 计数；驱动仓库头 Sync 展示） */
export interface GitSyncSummary {
	/** 当前分支名 */
	branch: string;
	/** 是否已建立上游 */
	hasUpstream: boolean;
	/** 本地领先上游的提交数（待推送 / outgoing） */
	ahead: number;
	/** 落后上游的提交数（待拉取 / incoming） */
	behind: number;
}

/** 空同步摘要（无上游 / 非仓库 / 加载失败） */
const EMPTY_GIT_SYNC: GitSyncSummary = { branch: '', hasUpstream: false, ahead: 0, behind: 0 };

/** 大仓库的 diff 预览分批加载，避免一次返回超大对象卡住渲染线程。 */
const GIT_DIFF_PREVIEW_BATCH_SIZE = 24;

/** 无显式路径（自动预取）时的预算上限：只预取前若干条，避免 10k 变更触发数百次 spawn */
const GIT_DIFF_PREVIEW_AUTO_LIMIT = 200;

/** git:status 条目上限（超出截断并在渲染层提示） */
const GIT_STATUS_LIMIT = 10000;

/** git:status 重命名相似度阈值 */
const GIT_STATUS_SIMILARITY_THRESHOLD = 50;

/** 单条字符串滚动哈希（用于 status 条目快照签名，避免对大数组做整串 JSON 序列化） */
function rollingHash(text: string, seed: number): number {
	let hash = seed;
	for (let i = 0; i < text.length; i += 1) {
		hash = (hash * 31 + text.charCodeAt(i)) | 0;
	}
	return hash;
}

/**
 * 条目快照签名：长度 + 两个滚动哈希，等价判定条目集合是否变化而不构造大字符串。
 * @param entries 聚合返回的条目
 * @returns 数值签名
 */
function hashStatusEntries(entries: readonly GitStatusEntryLike[] | undefined): number {
	let hash = 17;
	for (const entry of entries ?? []) {
		hash = rollingHash(`${entry.rel}\u0000${entry.xy}`, hash);
	}
	return hash;
}

/**
 * 管理所有 Git 相关状态：分支、状态、diff 预览、分支列表。
 * 在 workspace 变化或文件系统触碰时自动刷新。
 */
export function useGitIntegration(shell: Shell | undefined, workspace: string | null) {
	const { t } = useI18n();
	// 视图偏好：未跟踪文件展示方式驱动 git:status 参数
	const { untrackedChanges } = useScmViewPrefs();
	const [gitBranch, setGitBranch] = useState('—');
	const [gitLines, setGitLines] = useState<string[]>([]);
	const [gitPathStatus, setGitPathStatus] = useState<GitPathStatusMap>({});
	const [gitChangedPaths, setGitChangedPaths] = useState<string[]>([]);
	/** porcelain v1 分区：主项目暂存区/工作区/未跟踪/冲突四列表（SCM 面板分组数据源） */
	const [gitStagedRels, setGitStagedRels] = useState<string[]>([]);
	const [gitUnstagedRels, setGitUnstagedRels] = useState<string[]>([]);
	const [gitUntrackedRels, setGitUntrackedRels] = useState<string[]>([]);
	const [gitConflictRels, setGitConflictRels] = useState<string[]>([]);
	/** 主项目与上游的领先/落后（仓库头 Sync 计数展示） */
	const [gitSync, setGitSync] = useState<GitSyncSummary>(EMPTY_GIT_SYNC);
	/** 参考根与上游的领先/落后：rootKey → 摘要 */
	const [referenceSyncStatus, setReferenceSyncStatus] = useState<Record<string, GitSyncSummary>>({});
	/** `git:status` 成功（有仓库且本机可执行 git）；否则 Agent 改动条回退为对话解析统计 */
	const [gitStatusOk, setGitStatusOk] = useState(false);
	/** 与 refreshGit 同步预取的本地分支列表（供分支选择器立即展示） */
	const [gitBranchList, setGitBranchList] = useState<string[]>([]);
	const [gitBranchListCurrent, setGitBranchListCurrent] = useState('');
	const [diffPreviews, setDiffPreviews] = useState<Record<string, DiffPreview>>({});
	const [diffLoading, setDiffLoading] = useState(false);
	const [gitActionError, setGitActionError] = useState<string | null>(null);
	const [treeEpoch, setTreeEpoch] = useState(0);
	// info 定向刷新信号（文件监听 paths 精确刷新）：null=无定向请求，走既有全量 fsEpoch 通道
	const [treeDirRefresh, setTreeDirRefresh] = useState<{ targets: { rootKey: string; rel: string }[] } | null>(null);
	const [gitBranchPickerOpen, setGitBranchPickerOpen] = useState(false);
	/** 参考项目只读 git 徽标：rootKey → 该根的 pathStatus（仅驱动树徽标，无任何 git 操作入口） */
	const [referencePathStatus, setReferencePathStatus] = useState<Record<string, GitPathStatusMap>>({});
	/** 参考项目只读变更列表：rootKey → changedPaths（SCM 面板按根分组展示，无写操作） */
	const [referenceChangedPaths, setReferenceChangedPaths] = useState<Record<string, string[]>>({});
	/** 参考项目 git 仓库可用性：rootKey → 是否 git 仓库（SCM 分组「非 git 仓库」灰态与写操作入口判定） */
	const [referenceIsRepo, setReferenceIsRepo] = useState<Record<string, boolean>>({});
	const diffLoadRunIdRef = useRef(0);
	const previewLoadActiveCountRef = useRef(0);
	const previewPathsInFlightRef = useRef<Set<string>>(new Set());
	const previewPathsLoadedRef = useRef<Set<string>>(new Set());
	/** 上一轮 git 状态快照（refreshGit diff 门禁：相同则跳过全部 setState，防 watcher 高频触发全树重渲染） */
	const lastGitSnapshotRef = useRef<string | null>(null);

	/** 拉取单个参考项目根的只读状态（非 git 目录优雅降级为空徽标） */
	const refreshReferenceStatus = useCallback(
		async (rootKey: string) => {
			if (!shell) {
				return;
			}
			// info 参考根只需状态/同步/路径徽标，跳过分支列表 spawn
			const aggregate = (await shell.invoke(
				'git:statusAggregate',
				{
					untrackedChanges,
					statusLimit: GIT_STATUS_LIMIT,
					similarityThreshold: GIT_STATUS_SIMILARITY_THRESHOLD,
				},
				rootKey,
				false
			)) as AggregateResp | null | undefined;
			if (aggregate && aggregate.aggregated === true) {
				const isRepo = Boolean(aggregate.ok && aggregate.isRepo);
				const view = deriveGitStatusView(aggregate.ok ? aggregate.entries : undefined);
				const sync = aggregate.ok ? aggregate.sync : undefined;
				setReferenceSyncStatus((prev) => ({
					...prev,
					[rootKey]:
						isRepo && sync
							? {
									branch: sync.branch ?? '',
									hasUpstream: sync.hasUpstream === true,
									ahead: sync.ahead ?? 0,
									behind: sync.behind ?? 0,
								}
							: EMPTY_GIT_SYNC,
				}));
				setReferencePathStatus((prev) => ({ ...prev, [rootKey]: isRepo ? view.pathStatus : {} }));
				setReferenceChangedPaths((prev) => ({
					...prev,
					[rootKey]: isRepo ? view.changedPaths : [],
				}));
				setReferenceIsRepo((prev) => {
					if (prev[rootKey] === isRepo) {
						return prev;
					}
					return { ...prev, [rootKey]: isRepo };
				});
				return;
			}
			// info 旧接口回退：聚合通道不可用时保持 statusForRoot + syncStatus 行为
			const [r, s] = (await Promise.all([
				shell.invoke('git:statusForRoot', rootKey),
				shell.invoke('git:syncStatus', rootKey),
			])) as [
				{ ok?: boolean; isRepo?: boolean; pathStatus?: GitPathStatusMap; changedPaths?: string[] },
				SyncOk,
			];
			const isRepo = Boolean(r?.ok && r.isRepo);
			// info 领先/落后：仅 git 仓库根展示；非仓库/失败置空
			setReferenceSyncStatus((prev) => ({
				...prev,
				[rootKey]:
					isRepo && s?.ok
						? { branch: s.branch ?? '', hasUpstream: s.hasUpstream === true, ahead: s.ahead ?? 0, behind: s.behind ?? 0 }
						: EMPTY_GIT_SYNC,
			}));
			setReferencePathStatus((prev) => ({
				...prev,
				[rootKey]: isRepo ? (r.pathStatus ?? {}) : {},
			}));
			// info 同步采集变更列表（SCM 分组展示）；非仓库置空
			setReferenceChangedPaths((prev) => ({
				...prev,
				[rootKey]: isRepo ? (r.changedPaths ?? []) : [],
			}));
			// info 同步记录仓库可用性（SCM 分组灰态展示；仅在值变化时 setState 避免无谓重渲）
			setReferenceIsRepo((prev) => {
				if (prev[rootKey] === isRepo) {
					return prev;
				}
				return { ...prev, [rootKey]: isRepo };
			});
		},
		[shell, untrackedChanges]
	);

	/** 移除参考项目后清理其徽标状态 */
	const clearReferenceStatus = useCallback((rootKey: string) => {
		setReferencePathStatus((prev) => {
			if (!(rootKey in prev)) {
				return prev;
			}
			const next = { ...prev };
			delete next[rootKey];
			return next;
		});
		setReferenceChangedPaths((prev) => {
			if (!(rootKey in prev)) {
				return prev;
			}
			const next = { ...prev };
			delete next[rootKey];
			return next;
		});
		setReferenceIsRepo((prev) => {
			if (!(rootKey in prev)) {
				return prev;
			}
			const next = { ...prev };
			delete next[rootKey];
			return next;
		});
		setReferenceSyncStatus((prev) => {
			if (!(rootKey in prev)) {
				return prev;
			}
			const next = { ...prev };
			delete next[rootKey];
			return next;
		});
	}, []);

	const refreshGit = useCallback(async (options?: RefreshGitOptions) => {
		if (!shell) {
			return;
		}
		// git:status 新签名：选项对象在前、rootKey 在后（主根显式传 main）
		const statusOptions = {
			untrackedChanges,
			statusLimit: GIT_STATUS_LIMIT,
			similarityThreshold: GIT_STATUS_SIMILARITY_THRESHOLD,
		};
		// info 优先走聚合通道：一次调用涵盖状态/分支/同步/操作状态（约 3 spawn），旧接口保留回退
		const aggregate = (await shell.invoke('git:statusAggregate', statusOptions, 'main')) as
			| AggregateResp
			| null
			| undefined;
		if (aggregate && aggregate.aggregated === true) {
			const entries = aggregate.ok ? (aggregate.entries ?? []) : [];
			const branches = aggregate.ok && Array.isArray(aggregate.branches) ? aggregate.branches : [];
			// info 快照签名：用条目滚动哈希代替整串 JSON，避免 10k 条目序列化开销
			const snapshot = JSON.stringify([
				aggregate.ok ? 1 : 0,
				aggregate.ok ? (aggregate.branch ?? '') : (aggregate.error ?? ''),
				aggregate.ok && aggregate.sync?.hasUpstream ? 1 : 0,
				aggregate.ok ? (aggregate.sync?.ahead ?? 0) : 0,
				aggregate.ok ? (aggregate.sync?.behind ?? 0) : 0,
				aggregate.ok ? (aggregate.repoState ?? 'none') : '',
				aggregate.ok && aggregate.truncated ? 1 : 0,
				aggregate.ok ? (aggregate.truncatedCount ?? 0) : 0,
				aggregate.ok ? entries.length : 0,
				aggregate.ok ? hashStatusEntries(entries) : 0,
				branches,
			]);
			// info 手动刷新/写操作收尾可强制绕过门禁：避免旧快照已写入但界面仍停留在上一帧时刷新无感
			if (!options?.force && snapshot === lastGitSnapshotRef.current) {
				return;
			}
			lastGitSnapshotRef.current = snapshot;
			diffLoadRunIdRef.current += 1;
			previewLoadActiveCountRef.current = 0;
			previewPathsInFlightRef.current = new Set();
			previewPathsLoadedRef.current = new Set();
			if (aggregate.ok) {
				if (aggregate.truncated) {
					setGitActionError(t('scm.validation.tooManyChanges', { count: GIT_STATUS_LIMIT }));
				}
				const view = deriveGitStatusView(entries);
				const currentBranch = aggregate.currentBranch ?? aggregate.branch ?? '';
				const sync = aggregate.sync;
				startTransition(() => {
					setGitStatusOk(true);
					setGitBranch(currentBranch || aggregate.branch || '—');
					setGitLines(view.lines);
					setGitPathStatus(view.pathStatus);
					setGitChangedPaths(view.changedPaths);
					setGitStagedRels(aggregate.stagedRels ?? []);
					setGitUnstagedRels(aggregate.unstagedRels ?? []);
					setGitUntrackedRels(aggregate.untrackedRels ?? []);
					setGitConflictRels(aggregate.conflictRels ?? []);
					setGitSync(
						sync
							? {
									branch: sync.branch ?? '',
									hasUpstream: sync.hasUpstream === true,
									ahead: sync.ahead ?? 0,
									behind: sync.behind ?? 0,
								}
							: EMPTY_GIT_SYNC
					);
					setGitBranchList(branches);
					setGitBranchListCurrent(currentBranch);
					setDiffPreviews({});
					setDiffLoading(false);
					// info 目录树刷新由 fs watcher 独立驱动；普通 status 刷新不再重拉已展开目录
					if (options?.force) {
						setTreeEpoch((n) => n + 1);
					}
				});
			} else {
				startTransition(() => {
					setGitStatusOk(false);
					setGitBranch('—');
					setGitLines([aggregate.error ?? 'Failed to load changes']);
					setGitPathStatus({});
					setGitChangedPaths([]);
					setGitStagedRels([]);
					setGitUnstagedRels([]);
					setGitUntrackedRels([]);
					setGitConflictRels([]);
					setGitSync(EMPTY_GIT_SYNC);
					setGitBranchList([]);
					setGitBranchListCurrent('');
					setDiffPreviews({});
					setDiffLoading(false);
				});
			}
			return;
		}
		// info 旧接口回退：聚合通道不可用（旧主进程/测试桩）时保持三次独立调用
		const [statusR, branchListR, syncR] = (await Promise.all([
			shell.invoke('git:status', statusOptions, 'main'),
			shell.invoke('git:listBranches'),
			shell.invoke('git:syncStatus'),
		])) as [StatusOk | StatusFail, BranchListOk | BranchListFail, SyncOk];
		// 用 startTransition 标记为非紧急更新：React 可在渲染期间让出主线程给鼠标/键盘事件，
		// 防止 git 状态批量 setState 触发的重渲染阻塞窗口拖动和其他 UI 交互。预览改为单独分批拉取。
		// info 快照 diff 门禁：与前一轮结果完全一致时整体跳过 setState（含 treeEpoch），
		// info 避免 watcher 高频触发下的无谓全树重渲染（上下文引用不变即跳过 reconcile）
		const snapshot = JSON.stringify([
			statusR.ok ? statusR : { ok: false, error: statusR.error ?? '' },
			branchListR.ok ? branchListR : { ok: false, error: branchListR.error ?? '' },
			syncR?.ok ? syncR : { ok: false },
		]);
		if (!options?.force && snapshot === lastGitSnapshotRef.current) {
			return;
		}
		lastGitSnapshotRef.current = snapshot;
		// 取消上一轮 diff 预览批加载；新的 changedPaths 到来后再按需重新补齐预览
		// info 门禁放行后才取消：快照未变 = changedPaths 未变，在途预览仍有效不中断
		diffLoadRunIdRef.current += 1;
		if (statusR.ok) {
			// 条目超限：经既有 git 动作提示通道告知仅展示前 N 条
			if (statusR.truncated) {
				setGitActionError(t('scm.validation.tooManyChanges', { count: GIT_STATUS_LIMIT }));
			}
			const changedPaths = statusR.changedPaths ?? [];
			const branchList = branchListR.ok && Array.isArray(branchListR.branches) ? branchListR.branches : [];
			const currentBranch = branchListR.ok && typeof branchListR.current === 'string' ? branchListR.current : '';
			previewLoadActiveCountRef.current = 0;
			previewPathsInFlightRef.current = new Set();
			previewPathsLoadedRef.current = new Set();
			startTransition(() => {
				setGitStatusOk(true);
				setGitBranch(currentBranch || statusR.branch || '—');
				setGitLines(statusR.lines);
				setGitPathStatus(statusR.pathStatus ?? {});
				setGitChangedPaths(changedPaths);
				setGitStagedRels(statusR.stagedRels ?? []);
				setGitUnstagedRels(statusR.unstagedRels ?? []);
				setGitUntrackedRels(statusR.untrackedRels ?? []);
				setGitConflictRels(statusR.conflictRels ?? []);
				// info 领先/落后（incoming/outgoing）：无上游/失败置空
				setGitSync(
					syncR?.ok
						? { branch: syncR.branch ?? '', hasUpstream: syncR.hasUpstream === true, ahead: syncR.ahead ?? 0, behind: syncR.behind ?? 0 }
						: EMPTY_GIT_SYNC
				);
				setGitBranchList(branchList);
				setGitBranchListCurrent(currentBranch);
				setDiffPreviews({});
				setDiffLoading(false);
				// info 目录树刷新由 fs watcher 独立驱动；普通 status 刷新不再重拉已展开目录
				if (options?.force) {
					setTreeEpoch((n) => n + 1);
				}
			});
		} else {
			previewLoadActiveCountRef.current = 0;
			previewPathsInFlightRef.current = new Set();
			previewPathsLoadedRef.current = new Set();
			startTransition(() => {
				setGitStatusOk(false);
				setGitBranch('—');
				setGitLines([statusR.error ?? 'Failed to load changes']);
				setGitPathStatus({});
				setGitChangedPaths([]);
				setGitStagedRels([]);
				setGitUnstagedRels([]);
				setGitUntrackedRels([]);
				setGitConflictRels([]);
				setGitSync(EMPTY_GIT_SYNC);
				setGitBranchList([]);
				setGitBranchListCurrent('');
				setDiffPreviews({});
				setDiffLoading(false);
			});
		}
	}, [shell, untrackedChanges, t]);

	const onGitBranchListFresh = useCallback((b: string[], c: string) => {
		setGitBranchList(b);
		setGitBranchListCurrent(c);
	}, []);

	/** 文件监听专用：磁盘确实变更时递增树 epoch（与 refreshGit 的快照门禁解耦，保证树总能重拉） */
	const bumpTreeEpoch = useCallback(() => {
		setTreeEpoch((n) => n + 1);
	}, []);

	/**
	 * 文件监听定向刷新：只重拉受影响的已加载目录（rootKey + rel 列表）。
	 * 非空 targets 产生新信号对象驱动 explorer 消费；空数组为专用置空语义
	 * （回 null，不再造新对象——避免消费方「转存→置空→再转存」回环）。
	 */
	const refreshTreeDirs = useCallback((targets: readonly { rootKey: string; rel: string }[]) => {
		if (targets.length === 0) {
			setTreeDirRefresh(null);
			return;
		}
		setTreeDirRefresh({ targets: [...targets] });
	}, []);

	// workspace 变化时先刷新轻量 git 状态：延后到空闲再跑，避免与切工作区首帧、大组件提交抢主线程。
	// info 同时重置快照门禁：不同工作区的状态可能恰好相同，重置保证切区必刷
	useEffect(() => {
		lastGitSnapshotRef.current = null;
	}, [workspace]);
	useEffect(() => {
		if (!workspace || !shell) {
			return;
		}
		const idle =
			typeof window.requestIdleCallback === 'function'
				? window.requestIdleCallback.bind(window)
				: (cb: IdleRequestCallback) =>
						window.setTimeout(
							() => cb({ didTimeout: true, timeRemaining: () => 0 } as IdleDeadline),
							1
						);
		const cancel =
			typeof window.cancelIdleCallback === 'function'
				? window.cancelIdleCallback.bind(window)
				: (id: number) => window.clearTimeout(id);
		// 增加 timeout 到 2000ms，给切换工作区后的渲染和交互留出更多时间
		const id = idle(
			() => {
				void refreshGit();
			},
			{ timeout: 2000 }
		);
		return () => cancel(id);
	}, [workspace, shell, refreshGit]);

	const diffTotals = useMemo(() => {
		let additions = 0,
			deletions = 0;
		for (const p of gitChangedPaths) {
			const pr = diffPreviews[p];
			if (pr) {
				additions += pr.additions;
				deletions += pr.deletions;
			}
		}
		return { additions, deletions };
	}, [gitChangedPaths, diffPreviews]);

	/** Git 预览按需按批加载：仅请求可见/展开路径，避免一次性构造超大 preview map。 */
	const loadGitDiffPreviews = useCallback(async (requestedPaths?: readonly string[] | null) => {
		if (!shell) {
			return;
		}
		if (gitChangedPaths.length === 0) {
			return;
		}
		const changedPathMap = new Map<string, string>();
		for (const path of gitChangedPaths) {
			changedPathMap.set(normalizeWorkspaceRelPathForMatch(path), path);
		}
		const candidatePaths = (requestedPaths ?? gitChangedPaths)
			.map((path) => changedPathMap.get(normalizeWorkspaceRelPathForMatch(String(path))) ?? null)
			.filter((path): path is string => Boolean(path));
		const uniquePaths = [...new Set(candidatePaths)];
		// info 自动预取（未指定路径）只取有界前缀；显式可见/展开路径不受预算限制
		const boundedPaths =
			requestedPaths == null ? uniquePaths.slice(0, GIT_DIFF_PREVIEW_AUTO_LIMIT) : uniquePaths;
		const pathsToLoad = boundedPaths.filter((path) => {
			const key = normalizeWorkspaceRelPathForMatch(path);
			return (
				!previewPathsLoadedRef.current.has(key) &&
				!previewPathsInFlightRef.current.has(key)
			);
		});
		if (pathsToLoad.length === 0) {
			return;
		}
		const runId = diffLoadRunIdRef.current;
		previewLoadActiveCountRef.current += 1;
		for (const path of pathsToLoad) {
			previewPathsInFlightRef.current.add(normalizeWorkspaceRelPathForMatch(path));
		}
		startTransition(() => setDiffLoading(true));
		try {
			for (let i = 0; i < pathsToLoad.length; i += GIT_DIFF_PREVIEW_BATCH_SIZE) {
				const batch = pathsToLoad.slice(i, i + GIT_DIFF_PREVIEW_BATCH_SIZE);
				const diffR = (await shell.invoke('git:diffPreviews', batch)) as
					| { ok: true; previews: Record<string, DiffPreview> }
					| { ok: false };
				if (runId !== diffLoadRunIdRef.current) {
					return;
				}
				if (diffR.ok) {
					for (const path of batch) {
						const key = normalizeWorkspaceRelPathForMatch(path);
						previewPathsInFlightRef.current.delete(key);
						previewPathsLoadedRef.current.add(key);
					}
					startTransition(() => {
						setDiffPreviews((prev) => ({ ...prev, ...diffR.previews }));
					});
				} else {
					for (const path of batch) {
						previewPathsInFlightRef.current.delete(normalizeWorkspaceRelPathForMatch(path));
					}
				}
			}
		} catch (e) {
			console.error('[Git] loadGitDiffPreviews:', e);
			for (const path of pathsToLoad) {
				previewPathsInFlightRef.current.delete(normalizeWorkspaceRelPathForMatch(path));
			}
		} finally {
			previewLoadActiveCountRef.current = Math.max(0, previewLoadActiveCountRef.current - 1);
			if (runId === diffLoadRunIdRef.current && previewLoadActiveCountRef.current === 0) {
				startTransition(() => setDiffLoading(false));
			}
		}
	}, [shell, gitChangedPaths]);

	return {
		gitBranch,
		gitLines,
		gitPathStatus,
		gitChangedPaths,
		/** porcelain v1 分区（主项目 staged/unstaged/untracked/conflict） */
		gitStagedRels,
		gitUnstagedRels,
		gitUntrackedRels,
		gitConflictRels,
		/** 主项目与上游领先/落后（仓库头 Sync 计数） */
		gitSync,
		gitStatusOk,
		gitBranchList,
		gitBranchListCurrent,
		diffPreviews,
		diffLoading,
		gitActionError,
		setGitActionError,
		treeEpoch,
		/** 文件监听专用：磁盘变更时递增树 epoch（绕过 refreshGit 快照门禁） */
		bumpTreeEpoch,
		/** 文件监听定向刷新：只重拉受影响目录（paths 精确刷新通道） */
		refreshTreeDirs,
		/** 定向刷新信号（explorer 按引用变化消费；null=无定向请求） */
		treeDirRefresh,
		gitBranchPickerOpen,
		setGitBranchPickerOpen,
		diffTotals,
		refreshGit,
		loadGitDiffPreviews,
		onGitBranchListFresh,
		/** 参考项目只读 git 徽标（rootKey → pathStatus）与其刷新/清理 */
		referencePathStatus,
		/** 参考项目只读变更列表（rootKey → changedPaths；SCM 分组展示） */
		referenceChangedPaths,
		/** 参考项目 git 仓库可用性（rootKey → isRepo；SCM 分组灰态与写操作入口判定） */
		referenceIsRepo,
		/** 参考根与上游领先/落后（rootKey → 摘要；SCM 分组 Sync 计数） */
		referenceSyncStatus,
		refreshReferenceStatus,
		clearReferenceStatus,
	};
}
