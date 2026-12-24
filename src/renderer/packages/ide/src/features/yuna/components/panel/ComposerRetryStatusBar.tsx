/**
 * 自动重试进行状态行：展示「正在重试 (a/max)」+ 原因 + 退避倒计时。
 * 数据源为主进程 auto_retry 推送（真实重试状态）；无重试（retry=null）渲染 null 零痕迹。
 */
import { useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../../../../../agent-chat/src/i18n/I18nContext';
import type { AutoRetryStatusSnapshot } from '../../../../../../agent-chat/src/hooks/autoRetryStore';
import { computeRetryRemainingSeconds } from '../../utils/autoRetryStatus';

type Props = {
	/** 自动重试进行态快照（null=无重试，渲染 null） */
	retry: AutoRetryStatusSnapshot | null;
};

/** 自动重试进行状态行组件（无重试零痕迹） */
export function ComposerRetryStatusBar({ retry }: Props) {
	const { t } = useI18n();
	// info 当前时间取值：仅存在真实 deadline 时按秒推进，驱动倒计时刷新
	const [nowMs, setNowMs] = useState(() => Date.now());
	// info 真实恢复时间（缺省=无倒计时，只显示次数/原因）
	const deadlineEpochMs = retry?.deadlineEpochMs;

	useEffect(() => {
		if (deadlineEpochMs === undefined) {
			return;
		}
		// info 进入退避态先刷新一次当前时间，再每秒推进
		setNowMs(Date.now());
		const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
		return () => window.clearInterval(timer);
	}, [deadlineEpochMs]);

	// info 剩余秒数（无 deadline 为 null，不渲染倒计时片段）
	const remainingSeconds = useMemo(
		() => computeRetryRemainingSeconds(deadlineEpochMs, nowMs),
		[deadlineEpochMs, nowMs],
	);

	if (!retry) {
		return null;
	}

	return (
		<div className="ref-agent-retry-status" data-role="auto-retry-status" role="status">
			<span className="ref-agent-retry-status__dot" aria-hidden />
			<span>{t('agent.autoRetry.retrying', { attempt: retry.attempt, max: retry.maxAttempts })}</span>
			<span className="ref-agent-retry-status__reason">
				{t(`agent.autoRetry.reason.${retry.reason}`)}
			</span>
			{remainingSeconds !== null ? (
				<span className="ref-agent-retry-status__countdown">
					{t('agent.autoRetry.countdown', { seconds: remainingSeconds })}
				</span>
			) : null}
		</div>
	);
}
