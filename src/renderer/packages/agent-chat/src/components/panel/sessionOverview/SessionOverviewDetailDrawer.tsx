/** 会话总览宽抽屉：六区完整诊断、图表与明细列表。 */
import { useCallback, useState } from 'react';
import { Drawer } from 'antd';
import type { TFunction } from '../../../i18n';
import type { SessionContextUsageView } from '../../../utils/sessionContextTimeline';
import type { SessionOverviewDiagnostics } from '../../../utils/sessionOverviewDiagnostics';
import { getYunaRootPopupContainer } from '../../../utils/yunaPopupContainer';
import { IconCloseSmall } from '../../common/icons';
import { SessionOverviewChartSection } from './SessionOverviewChartSection';
import { SessionOverviewContextSection } from './SessionOverviewContextSection';
import { SessionOverviewEnvironmentSection } from './SessionOverviewEnvironmentSection';
import { SessionOverviewJobsDetail } from './SessionOverviewJobsDetail';
import { SessionOverviewStepsTable } from './SessionOverviewStepsTable';
import { SessionOverviewSubagentsDetail } from './SessionOverviewSubagentsDetail';

/** 宽抽屉入参 */
export interface SessionOverviewDetailDrawerProps {
	/** 是否打开 */
	readonly open: boolean;
	/** 关闭回调 */
	readonly onClose: () => void;
	/** 翻译函数 */
	readonly t: TFunction;
	/** 共享诊断模型 */
	readonly diagnostics: SessionOverviewDiagnostics;
	/** 上下文用量视图 */
	readonly usage: SessionContextUsageView | null;
	/** 当前线程 id */
	readonly threadId: string | null;
	/** 工作区根目录 */
	readonly workspaceRoot: string | null;
	/** 当前模型展示名 */
	readonly modelLabel: string | null;
	/** 后台任务是否加载中 */
	readonly jobsLoading: boolean;
	/** 后台任务错误 */
	readonly jobsError: string | null;
	/** 选中子智能体回调 */
	readonly onSelectAgent?: (agentId: string) => void;
	/** 打开子智能体标签页 */
	readonly onOpenAgentsView: () => void;
	/** 打开后台任务标签页 */
	readonly onOpenJobsView: () => void;
}

/** 抽屉挂载容器：优先窗口根弹层容器，测试无根节点时回退 body */
function resolveDrawerContainer(): HTMLElement {
	try {
		return getYunaRootPopupContainer();
	} catch {
		return document.body;
	}
}

/** 宽抽屉组件 */
export function SessionOverviewDetailDrawer({
	open,
	onClose,
	t,
	diagnostics,
	usage,
	threadId,
	workspaceRoot,
	modelLabel,
	jobsLoading,
	jobsError,
	onSelectAgent,
	onOpenAgentsView,
	onOpenJobsView,
}: SessionOverviewDetailDrawerProps) {
	/** 图表与步骤表共享的激活步骤 */
	const [activeKey, setActiveKey] = useState<string | null>(null);
	/** 更新激活步骤 */
	const handleActiveKeyChange = useCallback((key: string | null) => {
		setActiveKey(key);
	}, []);
	/** 关闭抽屉并清理选中态 */
	const handleClose = useCallback(() => {
		setActiveKey(null);
		onClose();
	}, [onClose]);
	/** 窗口上限 */
	const windowTokens = usage?.maxTokens ?? null;
	/** 抽屉标题区 */
	const title = (
		<div className="ref-session-overview-drawer-head-row">
			<div className="ref-session-overview-drawer-head">
				<strong>{t('agent.sessionOverview.detail.title')}</strong>
				<span>
					{t('agent.sessionOverview.detail.subtitle', {
						model: modelLabel ?? '—',
						thread: threadId ?? '—',
					})}
				</span>
			</div>
			<button
				type="button"
				className="ref-session-overview-action"
				onClick={handleClose}
				aria-label={t('common.close')}
				title={t('common.close')}
			>
				<IconCloseSmall />
			</button>
		</div>
	);
	return (
		<Drawer
			open={open}
			onClose={handleClose}
			title={title}
			placement="right"
			size="min(760px, calc(100vw - 48px))"
			rootClassName="ref-session-overview-drawer"
			getContainer={resolveDrawerContainer}
			closable={false}
			destroyOnHidden
			keyboard
			maskClosable
		>
			<div className="ref-session-overview-drawer-body">
				<section className="ref-session-overview-drawer-section" data-drawer-section="environment">
					<h3>{t('agent.sessionOverview.section.environment')}</h3>
					<SessionOverviewEnvironmentSection
						t={t}
						threadId={threadId}
						workspaceRoot={workspaceRoot}
						modelLabel={modelLabel}
						variant="full"
					/>
				</section>
				<section className="ref-session-overview-drawer-section" data-drawer-section="context">
					<h3>{t('agent.sessionOverview.section.context')}</h3>
					<SessionOverviewContextSection
						t={t}
						usage={usage}
						context={diagnostics.context}
						totals={diagnostics.totals}
						variant="full"
					/>
				</section>
				<section className="ref-session-overview-drawer-section" data-drawer-section="increments">
					<h3>{t('agent.sessionOverview.section.increments')}</h3>
					<SessionOverviewChartSection
						t={t}
						mode="delta"
						points={diagnostics.steps}
						variant="full"
						windowTokens={windowTokens}
						activeKey={activeKey}
						onActiveKeyChange={handleActiveKeyChange}
					/>
				</section>
				<section className="ref-session-overview-drawer-section" data-drawer-section="timeline">
					<h3>{t('agent.sessionOverview.section.timeline')}</h3>
					<SessionOverviewChartSection
						t={t}
						mode="total"
						points={diagnostics.steps}
						variant="full"
						windowTokens={windowTokens}
						activeKey={activeKey}
						onActiveKeyChange={handleActiveKeyChange}
					/>
				</section>
				<section className="ref-session-overview-drawer-section" data-drawer-section="steps">
					<h3>{t('agent.sessionOverview.steps.title')}</h3>
					<SessionOverviewStepsTable
						t={t}
						steps={diagnostics.steps}
						activeKey={activeKey}
						onActiveKeyChange={handleActiveKeyChange}
					/>
				</section>
				<section className="ref-session-overview-drawer-section" data-drawer-section="subagents">
					<h3>{t('agent.sessionOverview.section.subagents')}</h3>
					<SessionOverviewSubagentsDetail
						t={t}
						diagnostics={diagnostics}
						onSelectAgent={onSelectAgent}
						onOpenAgentsView={onOpenAgentsView}
					/>
				</section>
				<section className="ref-session-overview-drawer-section" data-drawer-section="jobs">
					<div className="ref-session-overview-drawer-section-head">
						<h3>{t('agent.sessionOverview.section.jobs')}</h3>
						<button type="button" className="ref-session-overview-link" onClick={onOpenJobsView}>
							{t('agent.sessionOverview.jobs.viewAll')}
						</button>
					</div>
					<SessionOverviewJobsDetail
						t={t}
						diagnostics={diagnostics}
						loading={jobsLoading}
						error={jobsError}
					/>
				</section>
			</div>
		</Drawer>
	);
}
