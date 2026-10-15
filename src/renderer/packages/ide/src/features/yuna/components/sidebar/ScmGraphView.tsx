import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Input } from 'antd';
import { useI18n } from '../../i18n';
import { layoutGraph, EMPTY_GRAPH_STATE, type GraphLayoutState, type GraphNodeLayout } from '../../utils/scmGraphLayout';
import { EditorThemeModal } from '../common/editorThemeModal.styles';
import { ScmContextMenu, type ScmMenuItem } from './ScmContextMenu';
import { ScmCommitContentView, type CommitFileEntry } from './ScmCommitContentView';
import { ScmIncomingOutgoing } from './ScmIncomingOutgoing';
import type { ScmViewMode } from '../../hooks/useScmViewPrefs';
import type { GitSyncSummary } from '../../hooks/useGitIntegration';

type Shell = NonNullable<Window['yunaShell']>;

/** 提交条目（git:logGraph 返回形状） */
interface GraphCommit {
	hash: string;
	parents: string[];
	author: string;
	date: number;
	subject: string;
	/** 完整提交消息正文（悬停展示完整信息） */
	body: string;
	refs: string[];
	isHead: boolean;
}

/** 提交变更文件条目形状见 ScmCommitContentView.CommitFileEntry */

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
};

/** 行高与泳道宽度（px） */
const ROW_H = 24;
const LANE_W = 14;
const NODE_Y = 12;
/** 每页提交数（滚动到底自动续页；小步加载保证首屏与滚动性能） */
const PAGE_SIZE = 20;
/** 虚拟滚动视口外缓冲行数 */
const OVERSCAN = 8;

/** 泳道色板（循环取色的 git graph 常见色系） */
const LANE_COLORS = ['#8ad0a0', '#e2c08d', '#7aa2f7', '#e08daa', '#8dc9e2', '#c7a5de', '#d9a06b'];

/** 泳道 x 坐标 */
const laneX = (lane: number): number => lane * LANE_W + LANE_W / 2 + 4;

/** 单行泳道 SVG（连线段 + 节点圆点） */
function GraphLane({ node }: { node: GraphNodeLayout }) {
	const paths: string[] = [];
	const lane = node.lane;
	for (let i = 0; i < node.beforeLanes.length; i += 1) {
		const head = node.beforeLanes[i];
		if (head === undefined) {
			continue;
		}
		const x = laneX(i);
		if (node.inLanes.includes(i)) {
			// 入边：从上方折到节点
			paths.push(`M ${x} 0 L ${x} 6 L ${laneX(lane)} ${NODE_Y}`);
		} else if (node.afterLanes[i] === head) {
			// 贯穿竖线（处理前后同 head 且无弯折）
			paths.push(`M ${x} 0 L ${x} ${ROW_H}`);
		}
	}
	for (let i = 0; i < node.afterLanes.length; i += 1) {
		const head = node.afterLanes[i];
		if (head === undefined) {
			continue;
		}
		if (i !== lane && node.outLanes.includes(i)) {
			// 出边：从节点折到目标槽位
			paths.push(`M ${laneX(lane)} ${NODE_Y} L ${laneX(lane)} ${NODE_Y + 6} L ${laneX(i)} ${ROW_H}`);
		}
	}
	const colorOf = (slot: number): string => LANE_COLORS[slot % LANE_COLORS.length]!;
	return (
		<svg className="ref-scm-graph-lane" width={Math.max(node.laneCount * LANE_W + 8, LANE_W + 8)} height={ROW_H}>
			{paths.map((d, i) => (
				<path key={i} d={d} fill="none" stroke={d.includes(`L ${laneX(lane)} ${NODE_Y}`) ? colorOf(node.inLanes[0] ?? lane) : colorOf(i)} strokeWidth="1.4" />
			))}
			<circle cx={laneX(lane)} cy={NODE_Y} r={3.4} fill={colorOf(lane)} stroke="var(--void-bg-0)" strokeWidth="1.4" />
		</svg>
	);
}

/**
 * 提交图画布视图：SVG 泳道连线 + 提交列表（分页续算，滚动到底加载下一页）；
 * 行点击展开该提交变更文件列表（git:showCommit），点文件经编辑器 tab 打开 hash^ ↔ hash 内联 diff；
 * 行右键菜单：打开更改/签出/创建分支/拣选/还原/复制 ID/复制消息。
 */
export const ScmGraphView = memo(function ScmGraphView({ shell, rootKey, active = true, onActionError, onActionInfo, onActionDone, onOpenCommitFile, historyViewMode = 'tree', sync }: Props) {
	const { t } = useI18n();
	const [commits, setCommits] = useState<GraphCommit[]>([]);
	const [nodes, setNodes] = useState<GraphNodeLayout[]>([]);
	const [loading, setLoading] = useState(false);
	const [hasMore, setHasMore] = useState(true);
	// 布局遗留状态（分页增量续算）
	const layoutStateRef = useRef<GraphLayoutState>(EMPTY_GRAPH_STATE);
	// 已加载页数
	const pageRef = useRef(0);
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

	/** 拉取一页提交并增量续算布局 */
	const loadPage = useCallback(
		async (page: number) => {
			if (!shell || loadingRef.current) {
				return;
			}
			loadingRef.current = true;
			setLoading(true);
			try {
				const r = (await shell.invoke('git:logGraph', PAGE_SIZE, page * PAGE_SIZE, rootKey)) as {
					ok?: boolean;
					commits?: GraphCommit[];
				};
				const list = Array.isArray(r?.commits) ? r.commits : [];
				const { nodes: nextNodes, state } = layoutGraph(list, layoutStateRef.current);
				layoutStateRef.current = state;
				pageRef.current = page;
				setCommits((prev) => (page === 0 ? list : [...prev, ...list]));
				setNodes((prev) => (page === 0 ? nextNodes : [...prev, ...nextNodes]));
				setHasMore(list.length >= PAGE_SIZE);
			} finally {
				loadingRef.current = false;
				setLoading(false);
			}
		},
		[shell, rootKey],
	);

	/** 挂载/换根：重置并加载首页 */
	useEffect(() => {
		layoutStateRef.current = EMPTY_GRAPH_STATE;
		pageRef.current = 0;
		setCommits([]);
		setNodes([]);
		setHasMore(true);
		setExpandedHash(null);
		void loadPage(0);
	}, [shell, rootKey, loadPage]);

	/** 保活挂载：视图重新可见（active false→true）时重置分页并重拉首页（保留行展开态） */
	const prevActiveRef = useRef(active);
	useEffect(() => {
		if (active && !prevActiveRef.current) {
			layoutStateRef.current = EMPTY_GRAPH_STATE;
			pageRef.current = 0;
			setHasMore(true);
			void loadPage(0);
		}
		prevActiveRef.current = active;
	}, [active, loadPage]);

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

	/** 提交行信息（相对时间简化为日期） */
	const dateLabel = (ts: number): string => {
		if (!ts) {
			return '';
		}
		const d = new Date(ts * 1000);
		return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
	};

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

	const rows = useMemo(() => commits.map((c, i) => ({ commit: c, node: nodes[i] })).filter((r) => r.node), [commits, nodes]);

	// info 虚拟滚动：仅渲染视口窗口行（长历史列表不再整表铺 DOM）；展开详情随行渲染，measureElement 动态测高
	const virtualizer = useVirtualizer({
		count: rows.length,
		getScrollElement: () => scrollRef.current,
		estimateSize: () => ROW_H,
		overscan: OVERSCAN,
	});

	return (
		<div className="ref-scm-graph">
			<div className="ref-scm-graph-scroll" ref={scrollRef} onScroll={handleScroll}>
				{/* info 待拉取/待推送分组（领先/落后提交；与上游同步后由 signal 重取） */}
				<ScmIncomingOutgoing
					shell={shell}
					rootKey={rootKey}
					historyViewMode={historyViewMode}
					onOpenCommitFile={onOpenCommitFile}
					reloadSignal={sync ? sync.ahead + sync.behind : undefined}
				/>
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
							const { commit, node } = rows[vi.index]!;
							return (
								<div
									key={commit.hash}
									data-index={vi.index}
									ref={virtualizer.measureElement}
									style={{ transform: `translateY(${vi.start}px)`, position: 'absolute', width: '100%' }}
								>
									<div
										className={`ref-scm-graph-row ${expandedHash === commit.hash ? 'is-expanded' : ''}`}
										// info 键盘可达：Enter/Space 等价点击展开/收起（Space 阻止滚动默认行为）
										role="button"
										tabIndex={0}
										onClick={() => void toggleDetail(commit.hash)}
										onKeyDown={(e) => {
											if (e.key === 'Enter' || e.key === ' ') {
												e.preventDefault();
												void toggleDetail(commit.hash);
											}
										}}
										onContextMenu={(e) => {
											e.preventDefault();
											e.stopPropagation();
											setCommitMenu({ x: e.clientX, y: e.clientY, hash: commit.hash });
										}}
										// info 悬停展示完整提交信息（作者 + 日期 + subject + body）
										title={`${commit.author} ${dateLabel(commit.date)}\n${commit.subject}${commit.body ? `\n\n${commit.body}` : ''}`}
									>
										<GraphLane node={node} />
										<span className="ref-scm-graph-subject">{commit.subject}</span>
										{commit.isHead ? <span className="ref-scm-graph-ref ref-scm-graph-ref--head">HEAD</span> : null}
										{commit.refs.map((ref) => (
											<span key={ref} className="ref-scm-graph-ref">{ref}</span>
										))}
										{/* 行内仅保留日期（窄面板腾出 subject 宽度；作者进悬停信息） */}
										<span className="ref-scm-graph-meta">{dateLabel(commit.date)}</span>
									</div>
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
