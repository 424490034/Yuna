/**
 * 协作共享卡片 guest 区域：房间号、显示名、口令与加入/离开操作。
 */
import { useI18n } from '../../../i18n';
import type { CollabGuestView, CollabRoomView } from '../../../types/collabTypes';
import { CollabKeyPreloadNotice } from './CollabKeyPreloadNotice';
import type { CollabGuestKeyPreloadStatus } from './useCollabGuestKeyPreload';

interface CollabJoinSectionProps {
	/** 已加入的房间 */
	guestRoom: CollabRoomView | null;
	/** 当前 guest */
	guest: CollabGuestView | null;
	/** 房间号输入 */
	roomId: string;
	/** 显示名输入 */
	displayName: string;
	/** 口令输入 */
	passphrase: string;
	/** relay 地址输入 */
	relayUrl: string;
	/** relay 令牌输入 */
	relayToken: string;
	/** 是否请求中 */
	loading: boolean;
	/** 房间号变更 */
	onChangeRoomId: (value: string) => void;
	/** 显示名变更 */
	onChangeDisplayName: (value: string) => void;
	/** 口令变更 */
	onChangePassphrase: (value: string) => void;
	/** relay 地址变更 */
	onChangeRelayUrl: (value: string) => void;
	/** relay 令牌变更 */
	onChangeRelayToken: (value: string) => void;
	/** 写令牌输入 */
	writeToken: string;
	/** 是否展示写权限入口（v3 且宿主需要写权限） */
	writeTokenVisible: boolean;
	/** 写令牌是否提交中 */
	writeTokenLoading: boolean;
	/** 是否已获得写权限 */
	writeTokenGranted: boolean;
	/** 是否已提交等待宿主校验 */
	writeTokenSubmitted: boolean;
	/** 写令牌安全错误文案 */
	writeTokenError: string | null;
	/** 写令牌变更 */
	onChangeWriteToken: (value: string) => void;
	/** 提交写令牌 */
	onSubmitWriteToken: () => void;
	/** 加入 */
	onJoin: () => void;
	/** 离开 */
	onLeave: () => void;
	/** guest 密钥预载状态 */
	preloadStatus?: CollabGuestKeyPreloadStatus;
	/** 重试密钥预载 */
	onRetryPreload?: () => void;
}

/** guest 加入区域 */
export function CollabJoinSection(props: CollabJoinSectionProps) {
	const {
		guestRoom,
		guest,
		roomId,
		displayName,
		passphrase,
		relayUrl,
		relayToken,
		loading,
		onChangeRoomId,
		onChangeDisplayName,
		onChangePassphrase,
		onChangeRelayUrl,
		onChangeRelayToken,
		writeToken,
		writeTokenVisible,
		writeTokenLoading,
		writeTokenGranted,
		writeTokenSubmitted,
		writeTokenError,
		onChangeWriteToken,
		onSubmitWriteToken,
		onJoin,
		onLeave,
		preloadStatus = 'idle',
		onRetryPreload,
	} = props;
	const { t } = useI18n();
	const joined = Boolean(guest);

	/** 写权限状态文案 */
	const writeTokenStatus = writeTokenGranted
		? t('settings.collab.writeToken.statusGranted')
		: writeTokenLoading
			? t('settings.collab.writeToken.statusSubmitting')
			: writeTokenSubmitted
				? t('settings.collab.writeToken.statusPending')
				: t('settings.collab.writeToken.statusIdle');

	return (
		<>
			<div className="ref-settings-agent-card-row">
				<div>
					<div className="ref-settings-agent-card-title">
						{t('settings.collab.join.title')}
					</div>
					<p className="ref-settings-agent-card-desc">
						{t('settings.collab.join.desc')}
					</p>
				</div>
				<button
					type="button"
					className="ref-settings-add-model"
					onClick={onJoin}
					disabled={loading || joined}
					aria-busy={loading}
				>
					{loading
						? t('settings.collab.host.processing')
						: t('settings.collab.join.join')}
				</button>
			</div>

			<div className="ref-settings-collab-grid">
				<label className="ref-settings-field ref-settings-field--compact">
					<span>{t('settings.collab.join.roomIdLabel')}</span>
					<input
						value={roomId}
						onChange={(event) => onChangeRoomId(event.target.value)}
						placeholder={t('settings.collab.join.roomIdPlaceholder')}
						disabled={joined}
					/>
				</label>
				<label className="ref-settings-field ref-settings-field--compact">
					<span>{t('settings.collab.join.displayNameLabel')}</span>
					<input
						value={displayName}
						onChange={(event) => onChangeDisplayName(event.target.value)}
						placeholder={t('settings.collab.join.displayNamePlaceholder')}
						disabled={joined}
					/>
				</label>
				<label className="ref-settings-field ref-settings-field--compact">
					<span>{t('settings.collab.join.passphraseLabel')}</span>
					<input
						type="password"
						value={passphrase}
						onChange={(event) => onChangePassphrase(event.target.value)}
						placeholder={t('settings.collab.join.passphrasePlaceholder')}
						disabled={joined}
					/>
				</label>
				<label className="ref-settings-field ref-settings-field--compact">
					<span>{t('settings.collab.join.relayUrlLabel')}</span>
					<input
						value={relayUrl}
						onChange={(event) => onChangeRelayUrl(event.target.value)}
						placeholder={t('settings.collab.join.relayUrlPlaceholder')}
						disabled={joined}
					/>
				</label>
				<label className="ref-settings-field ref-settings-field--compact">
					<span>{t('settings.collab.join.relayTokenLabel')}</span>
					<input
						type="password"
						value={relayToken}
						onChange={(event) => onChangeRelayToken(event.target.value)}
						placeholder={t('settings.collab.join.relayTokenPlaceholder')}
						disabled={joined}
					/>
				</label>
			</div>

			{!joined ? <CollabKeyPreloadNotice status={preloadStatus} onRetry={onRetryPreload} /> : null}

			{guest && guestRoom ? (
				<div className="ref-settings-collab-status">
					<span>
						{t('settings.collab.join.joinedLabel')}{' '}
						<strong>{guestRoom.roomId}</strong>
					</span>
					<span className="ref-settings-collab-badge">
						{t('settings.collab.join.received', { count: guest.entryCount })}
					</span>
					<button type="button" className="ref-settings-remove-model" onClick={onLeave} disabled={loading}>
						{t('settings.collab.join.leave')}
					</button>
				</div>
			) : null}

			{joined && writeTokenVisible ? (
				<div className="ref-settings-collab-write-token">
					<div className="ref-settings-agent-card-row">
						<div>
							<div className="ref-settings-agent-card-title">
								{t('settings.collab.writeToken.title')}
							</div>
							<p className="ref-settings-agent-card-desc">
								{t('settings.collab.writeToken.desc')}
							</p>
						</div>
						<span className="ref-settings-collab-badge">{writeTokenStatus}</span>
					</div>

					{writeTokenGranted ? null : (
						<div className="ref-settings-collab-grid">
							<label className="ref-settings-field ref-settings-field--compact">
								<span>{t('settings.collab.writeToken.label')}</span>
								<input
									type="password"
									value={writeToken}
									onChange={(event) => onChangeWriteToken(event.target.value)}
									placeholder={t('settings.collab.writeToken.placeholder')}
									disabled={writeTokenLoading}
									autoComplete="off"
									maxLength={512}
								/>
							</label>
							<button
								type="button"
								className="ref-settings-add-model"
								onClick={onSubmitWriteToken}
								disabled={writeTokenLoading || !writeToken.trim()}
								aria-busy={writeTokenLoading}
								title={t('settings.collab.writeToken.submit')}
								aria-label={t('settings.collab.writeToken.submit')}
							>
								{writeTokenLoading
									? t('settings.collab.writeToken.submitting')
									: t('settings.collab.writeToken.submit')}
							</button>
						</div>
					)}

					{writeTokenError ? (
						<p className="ref-settings-collab-error">{writeTokenError}</p>
					) : null}
				</div>
			) : null}
		</>
	);
}
