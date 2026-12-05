/**
 * guest 密钥预载提示：展示预取中、已预载与失败降级提示。
 */
import { useI18n } from '../../../i18n';
import type { CollabGuestKeyPreloadStatus } from './useCollabGuestKeyPreload';

interface CollabKeyPreloadNoticeProps {
	/** 预载状态 */
	status: CollabGuestKeyPreloadStatus;
	/** 重试预载 */
	onRetry?: () => void;
}

/** guest 密钥预载提示 */
export function CollabKeyPreloadNotice(props: CollabKeyPreloadNoticeProps) {
	const { t } = useI18n();
	if (props.status === 'idle') {
		return null;
	}
	return (
		<div className="ref-settings-collab-status">
			{props.status === 'loading' ? (
				<span className="ref-settings-collab-badge">{t('settings.collab.preload.loading')}</span>
			) : null}
			{props.status === 'ready' ? (
				<span className="ref-settings-collab-badge">{t('settings.collab.preload.ready')}</span>
			) : null}
			{props.status === 'failed' ? (
				<>
					<span className="ref-settings-collab-error">{t('settings.collab.preload.failed')}</span>
					{props.onRetry ? (
						<button
							type="button"
							className="ref-settings-add-model"
							onClick={props.onRetry}
							title={t('settings.collab.preload.retry')}
							aria-label={t('settings.collab.preload.retry')}
						>
							{t('settings.collab.preload.retry')}
						</button>
					) : null}
				</>
			) : null}
		</div>
	);
}
