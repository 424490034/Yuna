import { memo, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Input } from 'antd';
import { useI18n } from '../../../../../../agent-chat/src/i18n';
import { layoutGraph, EMPTY_GRAPH_STATE, type GraphLayoutState, type GraphRowModel } from '../../../../../../agent-chat/src/utils/scmGraphLayout';
import { EditorThemeModal } from '../../../../../../agent-chat/src/components/common/editorThemeModal.styles';
import { ScmContextMenu, type ScmMenuItem } from '../../../../../../agent-chat/src/components/sidebar/ScmContextMenu';
import { ScmCommitContentView, type CommitFileEntry } from './ScmCommitContentView';
import { ScmGraphHover } from './ScmGraphHover';
import { ScmGraphRow } from './ScmGraphRow';
import type { ScmViewMode } from '../../../../../../agent-chat/src/hooks/useScmViewPrefs';
import type { GitSyncSummary } from '../../../../../../agent-chat/src/hooks/useGitIntegration';
import type { GraphCommit, GraphCommitRef } from '../../../../../../agent-chat/src/types/scmGraph';

type Shell = NonNullable<Window['yunaShell']>;

/** git:logRange 上游差异提交条目（incoming/outgoing 共用形状） */
interface RangeCommit {
	hash: string;
	subject: string;
	author: string;
	/** 作者时间（unix 秒） */
	date: number;
}

type Props = {
	shell: Shell | undefined;
	/** 目标根（主项目 'main'；参考根 rootKey） */
	rootKey: string;
	/** 画布当前可见（保活挂载下隐藏为 false；重新可见时重拉首页，避免展示旧提交列表） */
	active?: boolean;
	/** 操作失败提示（沿用 SCM 错误 toast 通道） */
	onActionError?: (msg: string) => void;
	/** 操作成功轻提示（复制提交 ID/消息等，绿色 toast） */
	onActionInfo?: (msg: string) => void;
	/** 写操作成功后收尾（git/SCM 刷新联动） */
	onActionDone?: () => void;
	/** 点击变更文件：编辑器 tab 打开 hash^ ↔ hash 内联 diff */
	onOpenCommitFile?: (rel: string, hash: string, rootKey: string) => void;
	/** 提交内容视图模式（树/列表，由视图偏好下发） */
	historyViewMode?: ScmViewMode;
	/** 与上游的领先/落后（驱动「待拉取/待推送」分组重取信号） */
	sync?: GitSyncSummary;
	/** 引用过滤（仅展示指定分支/远端/标签的历史；缺省 = 当前 HEAD 历史） */
	refFilter?: string;
	/** 已加载历史中出现的引用集合变化回调（画布引用选择器数据源） */
	onRefsChange?: (refs: GraphCommitRef[]) => void;
	/** 是否展示「待拉取」分组 */
	showIncoming?: boolean;
	/** 是否展示「待推送」分组 */
	showOutgoing?: boolean;
};

/** 每页提交数（滚动到底自动续页；小步加载保证首屏与滚动性能） */
const PAGE_SIZE = 20;
/** 虚拟滚动视口外缓冲行数 */
const OVERSCAN = 8;
/** 悬停关闭延迟（ms）：给鼠标移入悬停面板留出桥接窗口 */
const HOVER_CLOSE_DELAY = 160;

/**
 * 提交图画布视图：泳道连线 + 提交列表（分页续算，滚动到底加载下一页）；
 * 行点击展开该提交变更文件列表（git:showCommit），点文件经编辑器 tab 打开 hash^ ↔ hash 内联 diff；
 * 行右键菜单：打开更改/签出/创建分支/拣选/还原/复制 ID/复制消息。
 */
export const ScmGraphView = memo(function ScmGraphView({
	shell,
	rootKey,
	active = true,
	onActionError,
	onActionInfo,
	onActionDone,
	onOpenCommitFile,
	historyViewMode = 'tree',
	sync,
	refFilter,
	onRefsChange,
	showIncoming = true,
	showOutgoing = true,
}: Props) {
	const { t } = useI18n();
	const [commits, setCommits] = useState<GraphCommit[]>([]);
	const [rows, setRows] = useState<GraphRowModel[]>([]);
	const [loading, setLoading] = useState(false);
	const [hasMore, setHasMore] = useState(true);
	// 布局遗留状态（分页增量续算）
	const layoutStateRef = useRef<GraphLayoutState>(EMPTY_GRAPH_STATE);
	// 已加载页数
	const pageRef = useRef(0);
	// 请求代际计数（重置视图即自增；迟到的旧代际响应整包丢弃，防重影/串页）
	const loadGenRef = useRef(0);
	// 重置期间待补拉标记（重置请求被防重入跳过时置位；迟到响应丢弃后据此补拉首页）
	const pendingResetRef = useRef(false);
	// 展开的提交 hash 与其变更文件列表
	const [expandedHash, setExpandedHash] = useState<string | null>(null);
	const [commitFiles, setCommitFiles] = useState<CommitFileEntry[]>([]);
	const [detailLoading, setDetailLoading] = useState(false);
	// 提交行右键菜单（hash = 目标提交）
	const [commitMenu, setCommitMenu] = useState<{ x: number; y: number; hash: string } | null>(null);
	// 详情请求竞态守卫（hash = 最新一次展开请求；过期响应静默丢弃）
	const detailReqRef = useRef<string | null>(null);
	// 从提交创建分支弹窗（hash = 起点）与分支名草稿
	const [branchDraftFor, setBranchDraftFor] = useState<string | null>(null);
	const [branchNameDraft, setBranchNameDraft] = useState('');
	// 滚动容器 ref（触底检测）
	const scrollRef = useRef<HTMLDivElement>(null);
	// 加载防重入标记（ref 快照：异步流程内读取最新值）
	const loadingRef = useRef(false);
	// info 上游差异并入图（VS Code 语义）：incoming（远端独有）前置为图行，随本地历史同图多泳道展示
	const [incomingCount, setIncomingCount] = useState(0);
	// info outgoing（本地领先提交）hash 集合：主列表命中行打 ↑ 待推送徽标
	const [outgoingHashes, setOutgoingHashes] = useState<ReadonlySet<string>>(() => new Set());

	/** 拉取一页提交并增量续算布局（首页同步并入上游差异：incoming 前置 + outgoing 打标；代际失配的迟到响应整包丢弃） */
	const loadPage = useCallback(
		async (page: number) => {
			if (!shell || loadingRef.current) {
				return;
			}
			loadingRef.current = true;
			setLoading(true);
			// info 快照当前代际与补拉意图：await 期间若发生重置（换根/重拉首页），gen 不再相等
			const gen = loadGenRef.current;
			let needsReload = false;
			try {
				// info 引用过滤视图不并入上游差异（仅当前 HEAD 历史）
				const isFirstPage = page === 0 && !refFilter;
				const [r, rangeR] = await Promise.all([
					shell.invoke('git:logGraph', PAGE_SIZE, page * PAGE_SIZE, refFilter ?? '', rootKey) as Promise<{
						ok?: boolean;
						commits?: GraphCommit[];
					}>,
					isFirstPage
						? (shell.invoke('git:logRange', 50, rootKey) as Promise<{
								ok?: boolean;
								incoming?: RangeCommit[];
								outgoing?: RangeCommit[];
							}>)
						: Promise.resolve(null),
				]);
				// info 代际失配：期间已重置视图（旧布局状态作废），迟到响应直接丢弃
				if (gen !== loadGenRef.current) {
					// info 重置请求曾被防重入跳过（无在途新请求覆盖）：finally 中补拉首页
					if (pendingResetRef.current) {
						pendingResetRef.current = false;
						needsReload = true;
					}
					return;
				}
				const list = Array.isArray(r?.commits) ? r.commits : [];
				let headList = list;
				if (isFirstPage) {
					// info incoming 按时间新→旧串父链：单链自成一条泳道，多提交线指示待拉取
					const incomingRaw = showIncoming && Array.isArray(rangeR?.incoming) ? [...rangeR.incoming] : [];
					incomingRaw.sort((a, b) => b.date - a.date);
					const incomingCommits: GraphCommit[] = incomingRaw.map((c, i) => ({
						hash: c.hash,
						parents: incomingRaw[i + 1] ? [incomingRaw[i + 1].hash] : [],
						author: c.author,
						date: c.date,
						subject: c.subject,
						body: '',
						refs: [],
						isHead: false,
					}));
					const outgoingRaw = showOutgoing && Array.isArray(rangeR?.outgoing) ? rangeR.outgoing : [];
					headList = [...incomingCommits, ...list];
					setIncomingCount(incomingCommits.length);
					setOutgoingHashes(new Set(outgoingRaw.map((c) => c.hash)));
				}
				const { rows: nextRows, state } = layoutGraph(headList, layoutStateRef.current);
				layoutStateRef.current = state;
				pageRef.current = page;
				setCommits((prev) => (page === 0 ? headList : [...prev, ...headList]));
				setRows((prev) => (page === 0 ? nextRows : [...prev, ...nextRows]));
				// info 续页判定按本地列表（incoming 为一次性前置，不占页额度）
				setHasMore(list.length >= PAGE_SIZE);
			} finally {
				loadingRef.current = false;
				setLoading(false);
				// info 补拉在防重入标记释放后发起（try 内发起会被自身在途状态拦截）
				if (needsReload) {
					void loadPageRef.current(0);
				}
			}
		},
		[shell, rootKey, refFilter, showIncoming, showOutgoing],
	);

	// 最新 loadPage 引用（代际失配补拉首页时取最新回调，避免旧闭包的过期 props）
	const loadPageRef = useRef(loadPage);

	/** 挂载/换根/换引用过滤/切换上游并入开关：重置并加载首页 */
	useEffect(() => {
		loadGenRef.current += 1;
		loadPageRef.current = loadPage;
		layoutStateRef.current = EMPTY_GRAPH_STATE;
		pageRef.current = 0;
		setCommits([]);
		setRows([]);
		setHasMore(true);
		setExpandedHash(null);
		// info 引用过滤视图不并入上游差异：先清零徽标/前置计数再拉，防残留
		setIncomingCount(0);
		setOutgoingHashes(new Set());
		// info 有在途请求时防重入会跳过本次拉取：置位待补拉标记，由迟到响应丢弃后补偿
		if (loadingRef.current) {
			pendingResetRef.current = true;
			return;
		}
		pendingResetRef.current = false;
		void loadPage(0);
	}, [shell, rootKey, refFilter, loadPage]);

	/** 领先/落后计数变化（pull/push/fetch 后）：重拉首页刷新上游差异并入行 */
	const prevSyncSignalRef = useRef('');
	useEffect(() => {
		const signal = `${sync?.ahead ?? 0}:${sync?.behind ?? 0}`;
		const prev = prevSyncSignalRef.current;
		prevSyncSignalRef.current = signal;
		// info 首跑不重拉（挂载主 effect 已负责），仅信号变化时重置并刷新
		if (prev === '' || prev === signal || !active || !shell || refFilter) {
			return;
		}
		loadGenRef.current += 1;
		loadPageRef.current = loadPage;
		layoutStateRef.current = EMPTY_GRAPH_STATE;
		pageRef.current = 0;
		setHasMore(true);
		if (loadingRef.current) {
			pendingResetRef.current = true;
			return;
		}
		pendingResetRef.current = false;
		void loadPage(0);
	}, [sync?.ahead, sync?.behind, active, shell, refFilter, loadPage]);

	/** 保活挂载：视图重新可见（active false→true）时重置分页并重拉首页（保留行展开态） */
	const prevActiveRef = useRef(active);
	useEffect(() => {
		if (active && !prevActiveRef.current) {
			loadGenRef.current += 1;
			loadPageRef.current = loadPage;
			layoutStateRef.current = EMPTY_GRAPH_STATE;
			pageRef.current = 0;
			setHasMore(true);
			if (loadingRef.current) {
				pendingResetRef.current = true;
			} else {
				pendingResetRef.current = false;
				void loadPage(0);
			}
		}
		prevActiveRef.current = active;
	}, [active, loadPage]);

	/** 已加载历史中的引用集合（画布引用选择器数据源；分支 → 远端 → 标签排序） */
	const loadedRefs = useMemo(() => {
		const map = new Map<string, GraphCommitRef>();
		for (const commit of commits) {
			for (const ref of commit.refs) {
				const key = `${ref.kind}:${ref.name}`;
				if (!map.has(key)) {
					map.set(key, ref);
				}
			}
		}
		const order: Record<GraphCommitRef['kind'], number> = { branch: 0, remote: 1, tag: 2 };
		return Array.from(map.values()).sort((a, b) => order[a.kind] - order[b.kind] || a.name.localeCompare(b.name));
	}, [commits]);

	/** 引用集合变化时上抛（供画布工具栏的引用选择器使用） */
	useEffect(() => {
		onRefsChange?.(loadedRefs);
	}, [loadedRefs, onRefsChange]);

	/** 滚动触底续页 */
	const handleScroll = useCallback(() => {
		const el = scrollRef.current;
		if (!el || loading || !hasMore) {
			return;
		}
		if (el.scrollTop + el.clientHeight >= el.scrollHeight - 40) {
			void loadPage(pageRef.current + 1);
		}
	}, [loading, hasMore, loadPage]);

	/** 行点击：展开/收起提交变更文件（懒加载 showCommit；竞态失效静默丢弃过期响应） */
	const toggleDetail = useCallback(
		async (hash: string) => {
			if (expandedHash === hash) {
				setExpandedHash(null);
				return;
			}
			setExpandedHash(hash);
			setCommitFiles([]);
			if (!shell) {
				return;
			}
			detailReqRef.current = hash;
			setDetailLoading(true);
			try {
				const r = (await shell.invoke('git:showCommit', hash, rootKey)) as {
					ok?: boolean;
					files?: CommitFileEntry[];
				};
				if (detailReqRef.current !== hash) {
					return;
				}
				setCommitFiles(Array.isArray(r?.files) ? r.files : []);
			} catch {
				// 竞态失效静默返回；当前请求失败则清空列表并提示
				if (detailReqRef.current !== hash) {
					return;
				}
				setCommitFiles([]);
				onActionError?.(t('scm.errAction'));
			} finally {
				if (detailReqRef.current === hash) {
					setDetailLoading(false);
				}
			}
		},
		[expandedHash, shell, rootKey, onActionError, t],
	);

	/** cherry-pick / revert / 签出等提交动作（冲突降级为错误提示引导终端处理；异常统一提示） */
	const runCommitAction = useCallback(
		async (action: 'git:cherryPick' | 'git:revertCommit' | 'git:checkoutCommit', hash: string) => {
			if (!shell) {
				return;
			}
			try {
				const r = (await shell.invoke(action, hash, rootKey)) as {
					ok?: boolean;
					error?: string;
					conflicts?: string[];
					detail?: string;
				};
				if (!r?.ok) {
					onActionError?.(r?.error === 'conflict' ? t('scm.conflictHint') : r?.detail || r?.error || t('scm.errAction'));
					return;
				}
				onActionDone?.();
			} catch {
				onActionError?.(t('scm.errAction'));
			}
		},
		[shell, rootKey, onActionError, onActionDone, t],
	);

	/** 复制提交 ID / 提交消息到剪贴板（成功轻提示；失败走错误 toast） */
	const copyCommitField = useCallback(
		async (text: string, successMsg: string) => {
			if (!shell) {
				return;
			}
			try {
				await shell.invoke('clipboard:writeText', text);
				onActionInfo?.(successMsg);
			} catch {
				onActionError?.(t('scm.errAction'));
			}
		},
		[shell, onActionInfo, onActionError, t],
	);

	/** 从提交创建分支（弹窗提交；起点为该提交 hash） */
	const submitBranchFromCommit = useCallback(async () => {
		const name = branchNameDraft.trim();
		if (!name || !branchDraftFor) {
			return;
		}
		if (!shell) {
			return;
		}
		const r = (await shell.invoke('git:createBranch', name, rootKey, branchDraftFor)) as {
			ok?: boolean;
			error?: string;
			detail?: string;
		};
		if (!r?.ok) {
			onActionError?.(r?.detail || r?.error || t('scm.errAction'));
			return;
		}
		setBranchDraftFor(null);
		setBranchNameDraft('');
		onActionDone?.();
	}, [branchNameDraft, branchDraftFor, shell, rootKey, onActionError, onActionDone, t]);

	/** 提交行右键菜单项（打开更改/签出/创建分支/拣选/还原/复制） */
	const commitMenuItems = useMemo(
		(): ScmMenuItem[] =>
			commitMenu
				? [
						{ key: 'openChanges', label: t('scm.openChanges'), onClick: () => void toggleDetail(commitMenu.hash) },
						{ key: 'checkoutCommit', label: t('scm.checkoutCommit'), onClick: () => void runCommitAction('git:checkoutCommit', commitMenu.hash) },
						{ key: 'createBranch', label: t('scm.createBranchFrom'), onClick: () => setBranchDraftFor(commitMenu.hash) },
						{ key: 'cherryPick', label: t('scm.cherryPick'), onClick: () => void runCommitAction('git:cherryPick', commitMenu.hash) },
						{ key: 'revert', label: t('scm.revert'), danger: true, onClick: () => void runCommitAction('git:revertCommit', commitMenu.hash) },
						{ key: 'copyId', label: t('scm.copyCommitId'), onClick: () => void copyCommitField(commitMenu.hash, t('scm.copiedId')) },
						{
							key: 'copyMessage',
							label: t('scm.copyCommitMessage'),
							onClick: () => {
								const c = commits.find((x) => x.hash === commitMenu.hash);
								void copyCommitField(c ? (c.body ? `${c.subject}\n\n${c.body}` : c.subject) : commitMenu.hash, t('scm.copiedMessage'));
							},
						},
					]
				: [],
		[commitMenu, t, toggleDetail, runCommitAction, copyCommitField, commits],
	);

	/** 行内「⋯」按钮：以按钮位置打开提交级动作菜单 */
	const openCommitMenu = useCallback((e: ReactMouseEvent, hash: string) => {
		const target = e.currentTarget as HTMLElement;
		const rect = target.getBoundingClientRect();
		setCommitMenu({ x: rect.left, y: rect.bottom + 2, hash });
	}, []);

	// info 画布级悬停单实例：同一时刻仅一个面板（行只上报事件，面板统一在此渲染）
	const [hover, setHover] = useState<{ hash: string; rect: DOMRect } | null>(null);
	// 悬停关闭计时器（行 → 面板移动桥接）
	const hoverCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

	/** 取消挂起的悬停关闭 */
	const cancelHoverClose = useCallback(() => {
		if (hoverCloseTimer.current) {
			clearTimeout(hoverCloseTimer.current);
			hoverCloseTimer.current = null;
		}
	}, []);

	/** 延迟关闭悬停面板（鼠标离行后留桥接窗口；期间新 hover 会取消关闭） */
	const scheduleHoverClose = useCallback(() => {
		cancelHoverClose();
		hoverCloseTimer.current = setTimeout(() => {
			setHover(null);
			hoverCloseTimer.current = null;
		}, HOVER_CLOSE_DELAY);
	}, [cancelHoverClose]);

	/** 行悬停上报：清挂起关闭并切换/刷新面板（新矩形替换旧值，同 hash 即滚动补偿） */
	const handleRowHover = useCallback(
		(hash: string, rect: DOMRect) => {
			cancelHoverClose();
			setHover({ hash, rect });
		},
		[cancelHoverClose],
	);

	/** 鼠标移入悬停面板本体：保持面板存活 */
	const cancelHoverOnPanel = useCallback(() => {
		cancelHoverClose();
	}, [cancelHoverClose]);

	/** 滚动即关闭悬停面板（行位置已失真；鼠标不动无 mouseleave，必须显式关闭防残留叠加） */
	const handleScrollCloseHover = useCallback(() => {
		cancelHoverClose();
		setHover(null);
		handleScroll();
	}, [cancelHoverClose, handleScroll]);

	// 卸载时清理悬停关闭计时器
	useEffect(
		() => () => {
			if (hoverCloseTimer.current) {
				clearTimeout(hoverCloseTimer.current);
			}
		},
		[],
	);

	/** 悬停面板数据源（hash 命中已加载提交才渲染；虚拟行回收后不残留） */
	const hoverCommit = hover ? commits.find((c) => c.hash === hover.hash) : undefined;
	const hoverRow = hover ? rows[commits.findIndex((c) => c.hash === hover?.hash)] : undefined;

	// info 虚拟滚动：仅渲染视口窗口行（长历史列表不再整表铺 DOM）；展开详情随行渲染，measureElement 动态测高
	const virtualizer = useVirtualizer({
		count: rows.length,
		getScrollElement: () => scrollRef.current,
		estimateSize: () => 22,
		overscan: OVERSCAN,
	});

	return (
		<div className="ref-scm-graph">
			<div className="ref-scm-graph-scroll" ref={scrollRef} onScroll={handleScrollCloseHover}>
				{/* info 上游差异已并入图行（incoming 前置 + outgoing 徽标），不再单独分块展示 */}
				{rows.length === 0 && loading ? (
					/* 首次加载：骨架屏占位（圆角卡 + 呼吸灰条） */
					<div className="ref-scm-graph-skeleton">
						<span className="ref-scm-graph-skeleton-line is-w60" />
						<span className="ref-scm-graph-skeleton-line is-w95" />
						<span className="ref-scm-graph-skeleton-line is-w95" />
						<span className="ref-scm-graph-skeleton-line is-w70" />
					</div>
				) : null}
				{rows.length === 0 && !loading ? (
					<div className="ref-scm-empty">{t('app.gitNoChanges')}</div>
				) : null}
				{rows.length > 0 ? (
					<div style={{ height: `${virtualizer.getTotalSize()}px`, position: 'relative' }}>
						{virtualizer.getVirtualItems().map((vi) => {
							const row = rows[vi.index]!;
							const commit = commits[vi.index];
							if (!commit) {
								return null;
							}
							return (
								<div
									key={commit.hash}
									data-index={vi.index}
									ref={virtualizer.measureElement}
									style={{ transform: `translateY(${vi.start}px)`, position: 'absolute', width: '100%' }}
								>
								<ScmGraphRow
									commit={commit}
									row={row}
									expanded={expandedHash === commit.hash}
									onToggle={(hash) => void toggleDetail(hash)}
									onOpenMenu={openCommitMenu}
									onHover={handleRowHover}
									onHoverEnd={scheduleHoverClose}
									// info 徽标：前置段为待拉取（↓）；命中 outgoing 集合为待推送（↑）
									syncBadge={
										vi.index < incomingCount
											? 'incoming'
											: outgoingHashes.has(commit.hash)
												? 'outgoing'
												: undefined
									}
								/>
									{expandedHash === commit.hash ? (
										<div className="ref-scm-graph-detail">
											{/* 完整提交消息（多行 pre-wrap 展示） */}
											<div className="ref-scm-graph-detail-msg">
												{commit.body ? `${commit.subject}\n\n${commit.body}` : commit.subject}
											</div>
											{detailLoading ? (
												<div className="ref-scm-graph-detail-file">{t('common.loading')}</div>
											) : commitFiles.length === 0 ? (
												<div className="ref-scm-graph-detail-file">{t('scm.noFiles')}</div>
											) : (
												<ScmCommitContentView
													files={commitFiles}
													viewMode={historyViewMode}
													onOpenFile={(rel) => onOpenCommitFile?.(rel, commit.hash, rootKey)}
												/>
											)}
										</div>
									) : null}
								</div>
							);
						})}
					</div>
				) : null}
				{loading && rows.length > 0 ? (
					/* 续页加载：骨架行占位 */
					<div className="ref-scm-graph-skeleton-rows">
						<span className="ref-scm-graph-skeleton-row" />
						<span className="ref-scm-graph-skeleton-row" />
						<span className="ref-scm-graph-skeleton-row" />
					</div>
				) : null}
			</div>
			{/* 提交行右键菜单 */}
			{commitMenu ? <ScmContextMenu x={commitMenu.x} y={commitMenu.y} items={commitMenuItems} onClose={() => setCommitMenu(null)} /> : null}
			{/* info 画布级悬停单实例面板：portal 到 body（fixed 定位），滚动/换行即切换或关闭，不再多层叠加 */}
			{hover && hoverCommit && hoverRow ? (
				<div
					className="ref-scm-graph-hover-anchor"
					onMouseEnter={cancelHoverOnPanel}
					onMouseLeave={scheduleHoverClose}
				>
					<ScmGraphHover rect={hover.rect} commit={hoverCommit} colorSlot={hoverRow.colorSlot} />
				</div>
			) : null}
			{/* 从提交创建分支弹窗（EditorThemeModal 挂载到窗口根容器 + 主题变量注入） */}
			<EditorThemeModal
				open={branchDraftFor !== null}
				title={t('scm.createBranchFrom')}
				okText={t('scm.commit')}
				cancelText={t('common.cancel')}
				zIndex={12000}
				destroyOnHidden
				onOk={() => void submitBranchFromCommit()}
				onCancel={() => {
					setBranchDraftFor(null);
					setBranchNameDraft('');
				}}
			>
				<Input
					value={branchNameDraft}
					placeholder={t('scm.newBranchPlaceholder')}
					autoFocus
					onChange={(e) => setBranchNameDraft(e.target.value)}
					onKeyDown={(e) => {
						if (e.key === 'Enter') {
							e.preventDefault();
							void submitBranchFromCommit();
						}
					}}
				/>
			</EditorThemeModal>
		</div>
	);
});
