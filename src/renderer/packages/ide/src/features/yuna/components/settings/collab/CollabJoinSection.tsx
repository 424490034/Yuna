/**
 * 协作共享卡片 guest 区域：房间号、显示名、口令与加入/离开操作。
 */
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
	const joined = Boolean(guest);

	return (
		<>
			<div className="ref-settings-agent-card-row">
				<div>
					<div className="ref-settings-agent-card-title">加入房间</div>
					<p className="ref-settings-agent-card-desc">输入房间号后以只读方式接收快照与增量。</p>
				</div>
				<button
					type="button"
					className="ref-settings-add-model"
					onClick={onJoin}
					disabled={loading || joined}
					aria-busy={loading}
				>
					{loading ? '处理中…' : '加入'}
				</button>
			</div>

			<div className="ref-settings-collab-grid">
				<label className="ref-settings-field ref-settings-field--compact">
					<span>房间号</span>
					<input
						value={roomId}
						onChange={(event) => onChangeRoomId(event.target.value)}
						placeholder="粘贴 host 分享的房间号"
						disabled={joined}
					/>
				</label>
				<label className="ref-settings-field ref-settings-field--compact">
					<span>显示名</span>
					<input
						value={displayName}
						onChange={(event) => onChangeDisplayName(event.target.value)}
						placeholder="guest"
						disabled={joined}
					/>
				</label>
				<label className="ref-settings-field ref-settings-field--compact">
					<span>房间口令</span>
					<input
						type="password"
						value={passphrase}
						onChange={(event) => onChangePassphrase(event.target.value)}
						placeholder="无口令可留空"
						disabled={joined}
					/>
				</label>
				<label className="ref-settings-field ref-settings-field--compact">
					<span>relay 地址（可选）</span>
					<input
						value={relayUrl}
						onChange={(event) => onChangeRelayUrl(event.target.value)}
						placeholder="wss://relay.example/room"
						disabled={joined}
					/>
				</label>
				<label className="ref-settings-field ref-settings-field--compact">
					<span>relay 令牌（可选）</span>
					<input
						type="password"
						value={relayToken}
						onChange={(event) => onChangeRelayToken(event.target.value)}
						placeholder="留空表示无令牌"
						disabled={joined}
					/>
				</label>
			</div>

			{guest && guestRoom ? (
				<div className="ref-settings-collab-status">
					<span>
						已加入 <strong>{guestRoom.roomId}</strong>
					</span>
					<span className="ref-settings-collab-badge">收到 {guest.entryCount} 条</span>
					<button type="button" className="ref-settings-remove-model" onClick={onLeave} disabled={loading}>
						离开
					</button>
				</div>
			) : null}
		</>
	);
}
