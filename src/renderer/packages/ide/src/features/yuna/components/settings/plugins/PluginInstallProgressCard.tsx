/**
 * PluginInstallProgressCard — 安装进度/取消/失败原因/回滚提示
 *
 * 仅在存在安装任务或正在发起时渲染，避免出现空白卡片。
 */
import { useMemo } from 'react';
import { useI18n } from '../../../i18n';
import { describePluginInstallError } from './pluginInstallErrorText';
import { PluginBuildApprovalCard } from './PluginBuildApprovalCard';
import type { PluginInstallJobPhase, PluginInstallJobView } from './usePluginInstallJob';

/** 组件入参 */
export interface PluginInstallProgressCardProps {
	/** 当前任务（null 表示尚未发起） */
	job: PluginInstallJobView | null;
	/** 是否正在发起 */
	starting: boolean;
	/** 是否正在取消 */
	cancelling: boolean;
	/** 取消回调 */
	onCancel: () => void;
	/** 重试回调 */
	onRetry: () => void;
	/** 构建放行回应回调 */
	onAnswerBuildApproval: (decision: 'allow' | 'deny', remember: boolean) => Promise<void>;
}

/** 进度阶段顺序 */
const PHASE_ORDER: PluginInstallJobPhase[] = [
	'queued',
	'resolving',
	'materializing',
	'verifying',
	'awaiting-build-approval',
	'writing',
	'done',
];

/** 阶段 → 进度位置 */
function phaseIndex(phase: PluginInstallJobPhase): number {
	const index = PHASE_ORDER.indexOf(phase);
	if (index < 0) {
		return 1;
	}
	return phase === 'activating' ? PHASE_ORDER.length - 1 : index;
}

/** 安装进度卡片 */
export function PluginInstallProgressCard(props: PluginInstallProgressCardProps) {
	const { job, starting, cancelling, onCancel, onRetry, onAnswerBuildApproval } = props;
	const { t } = useI18n();
	const currentIndex = useMemo(() => phaseIndex(job?.phase ?? 'queued'), [job?.phase]);
	const status = job?.status ?? 'running';
	const errorText = useMemo(
		() => (status === 'failed' ? describePluginInstallError(job?.error, t) : ''),
		[job?.error, status, t],
	);
	if (!job && !starting) {
		return null;
	}
	const pluginName = job?.pluginName ?? '';

	return (
		<div className="ref-settings-agent-card ref-settings-plugins-progress-card">
			<div className="ref-settings-plugins-progress-head">
				<div className="ref-settings-plugins-progress-copy">
					<strong className="ref-settings-plugins-progress-title">
						{t('settings.plugins.installProgressTitle', { name: pluginName })}
					</strong>
					<p className="ref-settings-agent-card-desc">
						{status === 'succeeded'
							? t('settings.plugins.installStatus.succeeded')
							: status === 'cancelled'
								? t('settings.plugins.installStatus.cancelled')
								: status === 'failed'
									? t('settings.plugins.installStatus.failed')
									: t(`settings.plugins.installPhase.${job?.phase ?? 'queued'}`)}
					</p>
				</div>
				<div className="ref-settings-plugins-progress-actions">
					{status === 'running' ? (
						<button
							type="button"
							className="ref-settings-plugins-marketplace-action-btn"
							onClick={onCancel}
							disabled={cancelling}
						>
							<span>
								{cancelling ? t('settings.plugins.installCancelling') : t('settings.plugins.installCancel')}
							</span>
						</button>
					) : null}
					{status === 'failed' || status === 'cancelled' ? (
						<button
							type="button"
							className="ref-settings-agent-new-btn ref-settings-agent-new-btn--emph"
							onClick={onRetry}
						>
							<span>{t('settings.plugins.installRetry')}</span>
						</button>
					) : null}
				</div>
			</div>

			<div className="ref-settings-plugins-progress-track">
				{PHASE_ORDER.map((phase, index) => {
					const done = status === 'succeeded' || index < currentIndex;
					const active = status === 'running' && index === currentIndex;
					return (
						<span
							key={phase}
							className={`ref-settings-plugins-progress-step${done ? ' is-done' : ''}${active ? ' is-active' : ''}`}
							title={t(`settings.plugins.installPhase.${phase}`)}
							aria-label={t(`settings.plugins.installPhase.${phase}`)}
						/>
					);
				})}
			</div>

			{errorText ? (
				<div className="ref-settings-plugins-inline-error" role="alert">
					{errorText}
				</div>
			) : null}
			{job?.rollback === 'old-version-kept' ? (
				<p className="ref-settings-proxy-hint ref-settings-plugins-progress-hint">
					{t('settings.plugins.installRollbackKept')}
				</p>
			) : null}
			{job?.buildApproval ? (
				<PluginBuildApprovalCard ask={job.buildApproval} onAnswer={onAnswerBuildApproval} />
			) : null}
		</div>
	);
}
