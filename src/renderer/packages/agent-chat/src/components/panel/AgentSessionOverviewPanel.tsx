/** Agent 会话总览面板：右侧栏「会话总览」标签页内容。 */
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import type { TFunction } from '../../i18n';
import type { AgentSessionState } from '../../hooks/useAgentSession';
import { useDshSessionContextTimeline } from '../../hooks/useDshSessionContextTimeline';
import { buildSessionContextUsage, foldSessionContextTimeline } from '../../utils/sessionContextTimeline';
import { PluginSlotOutlet } from '../../extensions/PluginSlotOutlet';
import { usePluginSlotRegistrations } from '../../extensions/usePluginSlotRegistrations';
import { resolvePluginSlotTitle, type PluginSlotContext } from '../../extensions/pluginSlotsCore';
import { IconCloseSmall } from '../common/icons';
import type { ComposerContextMeterState } from './ComposerGitBranchRow';
import { SessionOverviewSection } from './sessionOverview/SessionOverviewSection';
import { SessionOverviewEnvironmentSection } from './sessionOverview/SessionOverviewEnvironmentSection';
import { SessionOverviewContextSection } from './sessionOverview/SessionOverviewContextSection';
import { SessionOverviewChartSection } from './sessionOverview/SessionOverviewChartSection';
import { SessionOverviewSubagentsSection } from './sessionOverview/SessionOverviewSubagentsSection';
import { SessionOverviewJobsSection } from './sessionOverview/SessionOverviewJobsSection';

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

/** 分区排序描述 */
interface OverviewSectionEntry {
	/** 分区唯一 id（折叠状态键） */
	readonly id: string;
	/** 排序权重（越小越靠前） */
	readonly order: number;
	/** 分区标题 */
	readonly title: string;
	/** 分区内容 */
	readonly content: ReactNode;
}

/** 会话总览根组件：聚合原生分区与插件注册分区。 */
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
		[folded.latestUsage, contextMeter]
	);
	/** 插件注册的会话面板分区 */
	const pluginSections = usePluginSlotRegistrations('conversation.session.panel.section');
	/** 插件分区槽位上下文 */
	const pluginSectionContext = useMemo<PluginSlotContext>(
		() => ({ threadId, workspaceRoot, activeWorkflowId: null, t }),
		[threadId, workspaceRoot, t]
	);
	/** 原生分区 + 插件分区（按 order 升序，同 order 原生在前） */
	const sections = useMemo<OverviewSectionEntry[]>(() => {
		const entries: OverviewSectionEntry[] = [
			{
				id: 'environment',
				order: 0,
				title: t('agent.sessionOverview.section.environment'),
				content: (
					<SessionOverviewEnvironmentSection
						t={t}
						threadId={threadId}
						workspaceRoot={workspaceRoot}
						modelLabel={modelLabel}
					/>
				),
			},
			{
				id: 'context',
				order: 10,
				title: t('agent.sessionOverview.section.context'),
				content: <SessionOverviewContextSection t={t} usage={usage} />,
			},
			{
				id: 'increments',
				order: 20,
				title: t('agent.sessionOverview.section.increments'),
				content: <SessionOverviewChartSection t={t} mode="delta" points={folded.timeline} />,
			},
			{
				id: 'timeline',
				order: 30,
				title: t('agent.sessionOverview.section.timeline'),
				content: <SessionOverviewChartSection t={t} mode="total" points={folded.timeline} />,
			},
			{
				id: 'subagents',
				order: 200,
				title: t('agent.sessionOverview.section.subagents'),
				content: (
					<SessionOverviewSubagentsSection
						t={t}
						agentSession={agentSession}
						onSelectAgent={onSelectAgent}
						onOpenAgentsView={onOpenAgentsView}
					/>
				),
			},
			{
				id: 'jobs',
				order: 300,
				title: t('agent.sessionOverview.section.jobs'),
				content: (
					<SessionOverviewJobsSection
						t={t}
						threadId={threadId}
						onOpenJobsView={onOpenJobsView}
					/>
				),
			},
		];
		for (const registration of pluginSections) {
			/** 插件分区条目 id（注册描述符 id 或 keyed 格键） */
			const entryId = registration.entryId ?? registration.cellKey ?? '';
			/** 插件分区标题（读取时解析 thunk） */
			const title = resolvePluginSlotTitle(registration.meta);
			if (!entryId || !title) {
				continue;
			}
			entries.push({
				id: `plugin:${entryId}`,
				order: registration.order ?? 0,
				title,
				content: (
					<PluginSlotOutlet
						slotId="conversation.session.panel.section"
						only={entryId}
						context={pluginSectionContext}
					/>
				),
			});
		}
		return entries
			.map((entry, index) => ({ entry, index }))
			.sort((a, b) => a.entry.order - b.entry.order || a.index - b.index)
			.map(({ entry }) => entry);
	}, [
		t,
		threadId,
		workspaceRoot,
		modelLabel,
		usage,
		folded.timeline,
		agentSession,
		onSelectAgent,
		onOpenAgentsView,
		onOpenJobsView,
		pluginSections,
		pluginSectionContext,
	]);
	return (
		<div className="ref-session-overview">
			<header className="ref-session-overview-head">
				<strong className="ref-session-overview-title">{t('agent.sessionOverview.title')}</strong>
				<button
					type="button"
					className="ref-session-overview-close"
					onClick={onClose}
					aria-label={t('common.close')}
					title={t('common.close')}
				>
					<IconCloseSmall />
				</button>
			</header>
			<div className="ref-session-overview-body">
				{sections.map((section) => (
					<SessionOverviewSection
						key={section.id}
						id={section.id}
						title={section.title}
						collapsed={collapsed[section.id] === true}
						onToggle={toggleSection}
					>
						{section.content}
					</SessionOverviewSection>
				))}
			</div>
		</div>
	);
}
