/** 会话总览侧栏头部与顶部摘要行。 */
import type { TFunction } from '../../../i18n';
import type { SessionOverviewStats } from '../../../utils/sessionOverviewDiagnostics';
import { formatCompactDuration } from '../../../utils/sessionOverviewFormat';
import { IconCloseSmall, IconInfo } from '../../common/icons';

/** 侧栏头部入参 */
export interface SessionOverviewHeaderProps {
	/** 翻译函数 */
	readonly t: TFunction;
	/** 打开宽抽屉 */
	readonly onOpenDetail: () => void;
	/** 关闭侧栏 */
	readonly onClose: () => void;
}

/** 侧栏头部：标题、详细诊断入口与关闭按钮 */
export function SessionOverviewHeader({ t, onOpenDetail, onClose }: SessionOverviewHeaderProps) {
	return (
		<header className="ref-session-overview-head">
			<strong className="ref-session-overview-title">{t('agent.sessionOverview.title')}</strong>
			<div className="ref-session-overview-head-actions">
				<button
					type="button"
					className="ref-session-overview-action"
					onClick={onOpenDetail}
					aria-label={t('agent.sessionOverview.detail.open')}
					title={t('agent.sessionOverview.detail.open')}
				>
					<IconInfo />
				</button>
				<button
					type="button"
					className="ref-session-overview-close"
					onClick={onClose}
					aria-label={t('common.close')}
					title={t('common.close')}
				>
					<IconCloseSmall />
				</button>
			</div>
		</header>
	);
}

/** 顶部摘要行入参 */
export interface SessionOverviewSummaryLineProps {
	/** 翻译函数 */
	readonly t: TFunction;
	/** 会话统计 */
	readonly stats: SessionOverviewStats;
}

/** 顶部摘要行：轮次/步骤、耗时与压缩次数 */
export function SessionOverviewSummaryLine({ t, stats }: SessionOverviewSummaryLineProps) {
	return (
		<div className="ref-session-overview-summary">
			<span>
				{t('agent.sessionOverview.summary.turnsSteps', {
					turns: stats.turnCount,
					steps: stats.stepCount,
				})}
			</span>
			<span>
				{t('agent.sessionOverview.summary.duration', {
					duration: formatCompactDuration(stats.durationMs ?? Number.NaN) || '—',
				})}
			</span>
			<span>
				{t('agent.sessionOverview.summary.compactions', {
					count: stats.compactionCount,
				})}
			</span>
		</div>
	);
}
