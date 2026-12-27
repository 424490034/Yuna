/** Agent 会话总览面板：读取数据、共享诊断模型，并组装侧栏摘要与宽抽屉。 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { TFunction } from '../../i18n';
import { useAsyncJobs } from '../../hooks/useAsyncJobs';
import type { AgentSessionState } from '../../hooks/useAgentSession';
import { useDshSessionContextTimeline } from '../../hooks/useDshSessionContextTimeline';
import { buildSessionContextUsage, foldSessionContextTimeline } from '../../utils/sessionContextTimeline';
import { buildSessionOverviewDiagnostics } from '../../utils/sessionOverviewDiagnostics';
import type { ComposerContextMeterState } from './ComposerGitBranchRow';
import { SessionOverviewDetailDrawer } from './sessionOverview/SessionOverviewDetailDrawer';
import { SessionOverviewSidebarView } from './sessionOverview/SessionOverviewSidebarView';

/** 会话总览面板入参 */
export interface AgentSessionOverviewPanelProps {
	/** 翻译函数 */
	readonly t: TFunction;
	/** 当前线程 id */
	readonly threadId: string | null;
	/** 工作区根目录 */
	readonly workspaceRoot: string | null;
	/** 当前模型展示名 */
	readonly modelLabel: string | null;
	/** 上下文计量状态（缺失时不显示上下文分区数据） */
	readonly contextMeter: ComposerContextMeterState | null;
	/** 子智能体运行态 */
	readonly agentSession: AgentSessionState | null;
	/** 选中某个子智能体（切换既有面板的选中态） */
	readonly onSelectAgent?: (agentId: string) => void;
	/** 打开既有「子智能体」标签页 */
	readonly onOpenAgentsView: () => void;
	/** 打开既有「后台任务」标签页 */
	readonly onOpenJobsView: () => void;
	/** 关闭右侧栏 */
	readonly onClose: () => void;
}

/** 会话总览根组件：读取数据并组合侧栏摘要与宽抽屉。 */
export function AgentSessionOverviewPanel({
	t,
	threadId,
	workspaceRoot,
	modelLabel,
	contextMeter,
	agentSession,
	onSelectAgent,
	onOpenAgentsView,
	onOpenJobsView,
	onClose,
}: AgentSessionOverviewPanelProps) {
	/** 各分区折叠状态（缺省展开） */
	const [collapsed, setCollapsed] = useState<Readonly<Record<string, boolean>>>({});
	/** 宽抽屉是否打开 */
	const [detailOpen, setDetailOpen] = useState(false);
	/** 切换指定分区折叠状态 */
	const toggleSection = useCallback((id: string) => {
		setCollapsed((current) => ({ ...current, [id]: current[id] !== true }));
	}, []);
	/** 当前线程的 DSH 持久事件（用于上下文/增量/时间线） */
	const { events } = useDshSessionContextTimeline(threadId);
	/** 事件折叠后的时间线与最近一次权威 usage */
	const folded = useMemo(() => foldSessionContextTimeline(events), [events]);
	/** 上下文用量视图（权威 usage 优先，否则回落估算） */
	const usage = useMemo(
		() =>
			buildSessionContextUsage({
				latestUsage: folded.latestUsage,
				estimateTokens: contextMeter?.usedEstimate.tokens ?? null,
				maxTokens: contextMeter?.windowTokens ?? null,
			}),
		[folded.latestUsage, contextMeter],
	);
	/** 后台任务快照：抽屉打开或任务分区展开时激活，保证只轮询一次 */
	const jobsActive = detailOpen || collapsed.jobs !== true;
	const jobsState = useAsyncJobs(jobsActive, threadId);
	/** 共享诊断模型（侧栏摘要与宽抽屉同口径） */
	const diagnostics = useMemo(
		() =>
			buildSessionOverviewDiagnostics({
				timeline: folded.timeline,
				usage,
				contextMeter,
				eventStartedAt: folded.startedAt,
				eventEndedAt: folded.endedAt,
				agentsById: agentSession?.agentsById ?? null,
				jobs: jobsState.jobs,
			}),
		[
			agentSession?.agentsById,
			contextMeter,
			folded.endedAt,
			folded.startedAt,
			folded.timeline,
			jobsState.jobs,
			usage,
		],
	);
	/** 切换会话时关闭宽抽屉，避免展示上一会话数据 */
	useEffect(() => {
		setDetailOpen(false);
	}, [threadId]);
	/** 打开宽抽屉 */
	const handleOpenDetail = useCallback(() => {
		setDetailOpen(true);
	}, []);
	/** 关闭宽抽屉 */
	const handleCloseDetail = useCallback(() => {
		setDetailOpen(false);
	}, []);
	return (
		<>
			<SessionOverviewSidebarView
				t={t}
				threadId={threadId}
				workspaceRoot={workspaceRoot}
				modelLabel={modelLabel}
				diagnostics={diagnostics}
				usage={usage}
				timeline={folded.timeline}
				collapsed={collapsed}
				onToggleSection={toggleSection}
				onOpenDetail={handleOpenDetail}
				onClose={onClose}
				onSelectAgent={onSelectAgent}
				onOpenAgentsView={onOpenAgentsView}
				onOpenJobsView={onOpenJobsView}
				jobsLoading={jobsState.loading}
				jobsError={jobsState.error}
			/>
			<SessionOverviewDetailDrawer
				open={detailOpen}
				onClose={handleCloseDetail}
				t={t}
				diagnostics={diagnostics}
				usage={usage}
				threadId={threadId}
				workspaceRoot={workspaceRoot}
				modelLabel={modelLabel}
				jobsLoading={jobsState.loading}
				jobsError={jobsState.error}
				onSelectAgent={onSelectAgent}
				onOpenAgentsView={onOpenAgentsView}
				onOpenJobsView={onOpenJobsView}
			/>
		</>
	);
}
