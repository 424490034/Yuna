/**
 * 协作共享卡片 guest 区域：房间号、显示名、口令与加入/离开操作。
 */
import { useI18n } from '../../../i18n';
import type { CollabGuestView, CollabRoomView } from '../../../types/collabTypes';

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
	/** 加入 */
	onJoin: () => void;
	/** 离开 */
	onLeave: () => void;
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
		onJoin,
		onLeave,
	} = props;
	const { t } = useI18n();
	const joined = Boolean(guest);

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
		</>
	);
}
