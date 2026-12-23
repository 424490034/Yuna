/**
 * 协作共享卡片 host 区域：开关、可选口令、房间号与 relay 状态。
 */
import { useMemo } from 'react';
import { useI18n } from '../../../i18n';
import type { CollabGuestView, CollabRoomView } from '../../../types/collabTypes';

interface CollabHostSectionProps {
	/** 是否正在共享 */
	sharing: boolean;
	/** 当前房间 */
	room: CollabRoomView | null;
	/** 口令输入 */
	passphrase: string;
	/** relay 地址输入 */
	relayUrl: string;
	/** relay 令牌输入 */
	relayToken: string;
	/** 期望写令牌输入（可选，仅内存） */
	writeToken: string;
	/** host 视角的 guest 列表 */
	guests: CollabGuestView[];
	/** 口令变更 */
	onChangePassphrase: (value: string) => void;
	/** relay 地址变更 */
	onChangeRelayUrl: (value: string) => void;
	/** relay 令牌变更 */
	onChangeRelayToken: (value: string) => void;
	/** 期望写令牌变更 */
	onChangeWriteToken: (value: string) => void;
	/** 是否请求中 */
	loading: boolean;
	/** 切换共享 */
	onToggle: () => void;
	/** 复制房间号 */
	onCopyRoom: () => void;
}

/** host 共享区域 */
export function CollabHostSection(props: CollabHostSectionProps) {
	const {
		sharing,
		room,
		passphrase,
		relayUrl,
		relayToken,
		writeToken,
		guests,
		onChangePassphrase,
		onChangeRelayUrl,
		onChangeRelayToken,
		onChangeWriteToken,
		loading,
		onToggle,
		onCopyRoom,
	} = props;
	const { t } = useI18n();

	/** 当前共享状态文案 */
	const statusText = useMemo(() => {
		if (!sharing || !room) {
			return t('settings.collab.host.statusIdle');
		}
		return t('settings.collab.host.statusSummary', {
			participants: room.participants,
			entries: room.entryCount,
		});
	}, [room, sharing, t]);

	/** relay 状态文案（未配置时明确显示本地模式） */
	const relayText = useMemo(() => {
		if (!room?.relayEnabled) {
			return t('settings.collab.host.relayLocal');
		}
		return t('settings.collab.host.relayStatus', { status: room.relayStatus });
	}, [room, t]);

	return (
		<>
			<div className="ref-settings-agent-card-row">
				<div>
					<div className="ref-settings-agent-card-title">
						{t('settings.collab.host.title')}
					</div>
					<p className="ref-settings-agent-card-desc">
						{t('settings.collab.host.desc')}
					</p>
				</div>
				<button
					type="button"
					className={sharing ? 'ref-settings-remove-model' : 'ref-settings-add-model'}
					onClick={onToggle}
					disabled={loading}
					aria-busy={loading}
				>
					{loading
						? t('settings.collab.host.processing')
						: sharing
							? t('settings.collab.host.stop')
							: t('settings.collab.host.start')}
				</button>
			</div>

			<div className="ref-settings-collab-grid">
				<label className="ref-settings-field ref-settings-field--compact">
					<span>{t('settings.collab.host.stateLabel')}</span>
					<input value={statusText} readOnly />
				</label>
				<label className="ref-settings-field ref-settings-field--compact">
					<span>{t('settings.collab.host.passphraseLabel')}</span>
					<input
						type="password"
						value={passphrase}
						onChange={(event) => onChangePassphrase(event.target.value)}
						placeholder={t('settings.collab.host.passphrasePlaceholder')}
						disabled={sharing}
					/>
				</label>
				<label className="ref-settings-field ref-settings-field--compact">
					<span>{t('settings.collab.host.relayUrlLabel')}</span>
					<input
						value={relayUrl}
						onChange={(event) => onChangeRelayUrl(event.target.value)}
						placeholder={t('settings.collab.host.relayUrlPlaceholder')}
						disabled={sharing}
					/>
				</label>
				<label className="ref-settings-field ref-settings-field--compact">
					<span>{t('settings.collab.host.relayTokenLabel')}</span>
					<input
						type="password"
						value={relayToken}
						onChange={(event) => onChangeRelayToken(event.target.value)}
						placeholder={t('settings.collab.host.relayTokenPlaceholder')}
						disabled={sharing}
					/>
				</label>
				<label className="ref-settings-field ref-settings-field--compact">
					<span>{t('settings.collab.host.writeTokenLabel')}</span>
					<input
						type="password"
						value={writeToken}
						onChange={(event) => onChangeWriteToken(event.target.value)}
						placeholder={t('settings.collab.host.writeTokenPlaceholder')}
						disabled={sharing}
						autoComplete="off"
						maxLength={512}
					/>
				</label>
			</div>

			{sharing && room ? (
				<>
					<div className="ref-settings-collab-status">
						<span>
							{t('settings.collab.host.roomLabel')}
							<strong>{room.roomId}</strong>
						</span>
						<span className="ref-settings-collab-badge">{relayText}</span>
						<button type="button" className="ref-settings-remove-model" onClick={onCopyRoom}>
							{t('settings.collab.host.copyRoom')}
						</button>
					</div>
					{guests.length > 0 ? (
						<div className="ref-settings-collab-guests">
							<span className="ref-settings-collab-guests-label">
								{t('settings.collab.host.members')}
							</span>
							{guests.map(guest => (
								<span key={guest.guestId} className="ref-settings-collab-badge">
									{guest.displayName}
								</span>
							))}
						</div>
					) : null}
				</>
			) : null}
		</>
	);
}
