/** 会话总览侧栏视图：头部入口、摘要行与六区/插件分区组装。 */
import { useMemo, type ReactNode } from 'react';
import type { TFunction } from '../../../i18n';
import type {
	SessionContextTimelinePoint,
	SessionContextUsageView,
} from '../../../utils/sessionContextTimeline';
import type { SessionOverviewDiagnostics } from '../../../utils/sessionOverviewDiagnostics';
import { PluginSlotOutlet } from '../../../extensions/PluginSlotOutlet';
import { usePluginSlotRegistrations } from '../../../extensions/usePluginSlotRegistrations';
import { resolvePluginSlotTitle, type PluginSlotContext } from '../../../extensions/pluginSlotsCore';
import { SessionOverviewHeader, SessionOverviewSummaryLine } from './SessionOverviewSidebarHeader';
import { SessionOverviewSection } from './SessionOverviewSection';
import { SessionOverviewEnvironmentSection } from './SessionOverviewEnvironmentSection';
import { SessionOverviewContextSection } from './SessionOverviewContextSection';
import { SessionOverviewChartSection } from './SessionOverviewChartSection';
import { SessionOverviewSubagentsSection } from './SessionOverviewSubagentsSection';
import { SessionOverviewJobsSection } from './SessionOverviewJobsSection';

/** 侧栏视图入参 */
export interface SessionOverviewSidebarViewProps {
	/** 翻译函数 */
	readonly t: TFunction;
	/** 当前线程 id */
	readonly threadId: string | null;
	/** 工作区根目录 */
	readonly workspaceRoot: string | null;
	/** 当前模型展示名 */
	readonly modelLabel: string | null;
	/** 共享诊断模型 */
	readonly diagnostics: SessionOverviewDiagnostics;
	/** 上下文用量视图 */
	readonly usage: SessionContextUsageView | null;
	/** 折叠后的时间线 */
	readonly timeline: readonly SessionContextTimelinePoint[];
	/** 各分区折叠状态 */
	readonly collapsed: Readonly<Record<string, boolean>>;
	/** 切换分区折叠状态 */
	readonly onToggleSection: (id: string) => void;
	/** 打开宽抽屉 */
	readonly onOpenDetail: () => void;
	/** 关闭侧栏 */
	readonly onClose: () => void;
	/** 选中子智能体 */
	readonly onSelectAgent?: (agentId: string) => void;
	/** 打开子智能体标签页 */
	readonly onOpenAgentsView: () => void;
	/** 打开后台任务标签页 */
	readonly onOpenJobsView: () => void;
	/** 后台任务加载状态 */
	readonly jobsLoading: boolean;
	/** 后台任务错误 */
	readonly jobsError: string | null;
}

/** 分区排序条目 */
interface OverviewSectionEntry {
	/** 分区 id */
	readonly id: string;
	/** 排序权重 */
	readonly order: number;
	/** 分区标题 */
	readonly title: string;
	/** 分区内容 */
	readonly content: ReactNode;
}

/** 会话总览侧栏视图组件 */
export function SessionOverviewSidebarView({
	t,
	threadId,
	workspaceRoot,
	modelLabel,
	diagnostics,
	usage,
	timeline,
	collapsed,
	onToggleSection,
	onOpenDetail,
	onClose,
	onSelectAgent,
	onOpenAgentsView,
	onOpenJobsView,
	jobsLoading,
	jobsError,
}: SessionOverviewSidebarViewProps) {
	/** 插件注册的会话面板分区 */
	const pluginSections = usePluginSlotRegistrations('conversation.session.panel.section');
	/** 插件分区槽位上下文 */
	const pluginSectionContext = useMemo<PluginSlotContext>(
		() => ({ threadId, workspaceRoot, activeWorkflowId: null, t }),
		[threadId, workspaceRoot, t],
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
				content: (
					<SessionOverviewContextSection
						t={t}
						usage={usage}
						context={diagnostics.context}
						totals={diagnostics.totals}
					/>
				),
			},
			{
				id: 'increments',
				order: 20,
				title: t('agent.sessionOverview.section.increments'),
				content: (
					<SessionOverviewChartSection
						t={t}
						mode="delta"
						points={timeline}
						windowTokens={usage?.maxTokens ?? null}
					/>
				),
			},
			{
				id: 'timeline',
				order: 30,
				title: t('agent.sessionOverview.section.timeline'),
				content: (
					<SessionOverviewChartSection
						t={t}
						mode="total"
						points={timeline}
						windowTokens={usage?.maxTokens ?? null}
					/>
				),
			},
			{
				id: 'subagents',
				order: 200,
				title: t('agent.sessionOverview.section.subagents'),
				content: (
					<SessionOverviewSubagentsSection
						t={t}
						diagnostics={diagnostics}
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
						diagnostics={diagnostics}
						loading={jobsLoading}
						error={jobsError}
						onOpenJobsView={onOpenJobsView}
					/>
				),
			},
		];
		for (const registration of pluginSections) {
			const entryId = registration.entryId ?? registration.cellKey ?? '';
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
		timeline,
		diagnostics,
		jobsLoading,
		jobsError,
		onSelectAgent,
		onOpenAgentsView,
		onOpenJobsView,
		pluginSections,
		pluginSectionContext,
	]);
	return (
		<div className="ref-session-overview">
			<SessionOverviewHeader t={t} onOpenDetail={onOpenDetail} onClose={onClose} />
			<div className="ref-session-overview-body">
				<SessionOverviewSummaryLine t={t} stats={diagnostics.stats} />
				{sections.map((section) => (
					<SessionOverviewSection
						key={section.id}
						id={section.id}
						title={section.title}
						collapsed={collapsed[section.id] === true}
						onToggle={onToggleSection}
					>
						{section.content}
					</SessionOverviewSection>
				))}
			</div>
		</div>
	);
}
