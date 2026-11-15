/**
 * 协作共享卡片 host 区域：开关、可选口令、房间号与 relay 状态。
 */
import { useMemo } from 'react';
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
	/** host 视角的 guest 列表 */
	guests: CollabGuestView[];
	/** 口令变更 */
	onChangePassphrase: (value: string) => void;
	/** relay 地址变更 */
	onChangeRelayUrl: (value: string) => void;
	/** relay 令牌变更 */
	onChangeRelayToken: (value: string) => void;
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
		guests,
		onChangePassphrase,
		onChangeRelayUrl,
		onChangeRelayToken,
		loading,
		onToggle,
		onCopyRoom,
	} = props;

	/** 当前共享状态文案 */
	const statusText = useMemo(() => {
		if (!sharing || !room) {
			return '未共享';
		}
		return `${room.participants} 人 · ${room.entryCount} 条消息`;
	}, [room, sharing]);

	/** relay 状态文案（未配置时明确显示本地模式） */
	const relayText = useMemo(() => {
		if (!room?.relayEnabled) {
			return '本地模式';
		}
		return `中继 ${room.relayStatus}`;
	}, [room]);

	return (
		<>
			<div className="ref-settings-agent-card-row">
				<div>
					<div className="ref-settings-agent-card-title">共享会话</div>
					<p className="ref-settings-agent-card-desc">
						把当前会话注册为本地房间，其他窗口以只读 guest 加入；不依赖外部服务。
					</p>
				</div>
				<button
					type="button"
					className={sharing ? 'ref-settings-remove-model' : 'ref-settings-add-model'}
					onClick={onToggle}
					disabled={loading}
					aria-busy={loading}
				>
					{loading ? '处理中…' : sharing ? '停止共享' : '开始共享'}
				</button>
			</div>

			<div className="ref-settings-collab-grid">
				<label className="ref-settings-field ref-settings-field--compact">
					<span>当前状态</span>
					<input value={statusText} readOnly />
				</label>
				<label className="ref-settings-field ref-settings-field--compact">
					<span>口令（可选）</span>
					<input
						type="password"
						value={passphrase}
						onChange={(event) => onChangePassphrase(event.target.value)}
						placeholder="设置后 guest 需输入同一口令"
						disabled={sharing}
					/>
				</label>
				<label className="ref-settings-field ref-settings-field--compact">
					<span>relay 地址（可选）</span>
					<input
						value={relayUrl}
						onChange={(event) => onChangeRelayUrl(event.target.value)}
						placeholder="wss://relay.example/room"
						disabled={sharing}
					/>
				</label>
				<label className="ref-settings-field ref-settings-field--compact">
					<span>relay 令牌（可选）</span>
					<input
						type="password"
						value={relayToken}
						onChange={(event) => onChangeRelayToken(event.target.value)}
						placeholder="留空表示无令牌"
						disabled={sharing}
					/>
				</label>
			</div>

			{sharing && room ? (
				<>
					<div className="ref-settings-collab-status">
						<span>
							房间号：<strong>{room.roomId}</strong>
						</span>
						<span className="ref-settings-collab-badge">{relayText}</span>
						<button type="button" className="ref-settings-remove-model" onClick={onCopyRoom}>
							复制房间号
						</button>
					</div>
					{guests.length > 0 ? (
						<div className="ref-settings-collab-guests">
							<span className="ref-settings-collab-guests-label">房间成员</span>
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
