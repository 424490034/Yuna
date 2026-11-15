/**
 * 协作会话共享卡片：放在智能体设置「团队」tab 顶部。
 * host 开关创建/停止本地房间；guest 输入房间号只读加入。
 */
import { useCallback, useState } from 'react';
import { useCollabRpc } from '../../apis/collab';
import type {
	CollabGuestView,
	CollabRoomView,
	CollabRpcBody,
	CollabRpcResponse,
} from '../../types/collabTypes';
import { CollabHostSection } from './collab/CollabHostSection';
import { CollabJoinSection } from './collab/CollabJoinSection';
import { CollabSharedSessionView } from './collab/CollabSharedSessionView';
import { COLLAB_GUEST_ID_KEY, COLLAB_HOST_ID_KEY, ensureCollabId } from './collab/collabIds';
import { useCollabGuestStream } from './collab/useCollabGuestStream';
import { useCollabHeartbeat, useCollabRestore } from './collab/useCollabLifecycle';

interface SettingsCollabShareCardProps {
	/** 当前线程标识（host 共享目标） */
	threadId?: string;
}

/** 协作会话共享卡片 */
export function SettingsCollabShareCard({ threadId }: SettingsCollabShareCardProps) {
	const [, fetch] = useCollabRpc();
	const [hostId] = useState(() => ensureCollabId(COLLAB_HOST_ID_KEY));
	const [guestId] = useState(() => ensureCollabId(COLLAB_GUEST_ID_KEY));
	const [sharing, setSharing] = useState(false);
	const [room, setRoom] = useState<CollabRoomView | null>(null);
	const [guestRoom, setGuestRoom] = useState<CollabRoomView | null>(null);
	const [guest, setGuest] = useState<CollabGuestView | null>(null);
	const [hostPassphrase, setHostPassphrase] = useState('');
	const [joinRoomId, setJoinRoomId] = useState('');
	const [joinPassphrase, setJoinPassphrase] = useState('');
	const [displayName, setDisplayName] = useState('');
	const [hostRelayUrl, setHostRelayUrl] = useState('');
	const [hostRelayToken, setHostRelayToken] = useState('');
	const [joinRelayUrl, setJoinRelayUrl] = useState('');
	const [joinRelayToken, setJoinRelayToken] = useState('');
	const [guests, setGuests] = useState<CollabGuestView[]>([]);
	const [hostLoading, setHostLoading] = useState(false);
	const [joinLoading, setJoinLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [notice, setNotice] = useState<string | null>(null);

	/** 调用协作 RPC 并返回响应体 */
	const send = useCallback(
		async (body: CollabRpcBody): Promise<CollabRpcResponse> => {
			const response = await fetch({ data: body });
			return response.data;
		},
		[fetch]
	);

	// 保存最新 send 引用，供挂载恢复 effect 读取，避免依赖 useCallback 函数
	// 挂载恢复主进程里仍存活的房间状态
	useCollabRestore({
		send,
		hostId,
		guestId,
		onHostRoom: (hostRoom) => {
			setSharing(true);
			setRoom(hostRoom);
		},
		onGuestRoom: (room, guestView) => {
			setGuestRoom(room);
			setGuest(guestView);
		},
	});

	// host 共享期间心跳，避免主进程把空闲 host 判定为离线
	useCollabHeartbeat({
		send,
		active: sharing,
		actorId: hostId,
		onLost: () => {
			setSharing(false);
			setRoom(null);
			setGuests([]);
		},
		onStatus: (response) => {
			setGuests(response.guests ?? []);
		},
	});

	// guest 加入期间心跳并确认房间仍存活
	useCollabHeartbeat({
		send,
		active: Boolean(guest),
		actorId: guestId,
		onLost: () => {
			setGuest(null);
			setGuestRoom(null);
		},
	});

	// guest 加入后订阅共享内容流（SSE 优先，失败回落轮询）
	const { state: streamState, connection, reconnect } = useCollabGuestStream({
		guestId,
		active: Boolean(guest),
		send,
	});

	/** 切换 host 共享状态 */
	const handleToggleShare = useCallback(async () => {
		if (hostLoading) {
			return;
		}
		setError(null);
		setNotice(null);
		if (!sharing && !threadId) {
			setError('当前窗口没有可共享的会话');
			return;
		}
		setHostLoading(true);
		try {
			const result = await send(
				sharing
					? { action: 'stop', actorId: hostId }
					: {
							action: 'create',
							actorId: hostId,
							sessionId: threadId,
							readOnly: true,
							scope: 'session',
							...(hostPassphrase.trim() ? { passphrase: hostPassphrase.trim() } : {}),
							...(hostRelayUrl.trim() ? { relayUrl: hostRelayUrl.trim() } : {}),
							...(hostRelayToken.trim() ? { relayToken: hostRelayToken.trim() } : {}),
						}
			);
			if (!result.ok) {
				setError(result.error ?? '共享操作失败');
				return;
			}
			if (sharing) {
				setSharing(false);
				setRoom(null);
				setGuests([]);
				setNotice('已停止共享');
				return;
			}
			setSharing(true);
			setRoom(result.room ?? null);
			setGuests([]);
			setNotice('已开始共享当前会话');
			const status = await send({ action: 'status', actorId: hostId });
			if (status.ok) {
				setGuests(status.guests ?? []);
				if (status.room) {
					setRoom(status.room);
				}
			}
		} catch {
			setError('协作服务不可达，请稍后重试');
		} finally {
			setHostLoading(false);
		}
	}, [hostId, hostLoading, hostPassphrase, hostRelayToken, hostRelayUrl, send, sharing, threadId]);

	/** 只读加入房间 */
	const handleJoin = useCallback(async () => {
		if (joinLoading) {
			return;
		}
		const roomId = joinRoomId.trim();
		setError(null);
		setNotice(null);
		if (!roomId) {
			setError('请输入房间号');
			return;
		}
		setJoinLoading(true);
		try {
			const result = await send({
				action: 'join',
				guestId,
				roomId,
				...(displayName.trim() ? { displayName: displayName.trim() } : {}),
				...(joinPassphrase.trim() ? { passphrase: joinPassphrase.trim() } : {}),
				...(joinRelayUrl.trim() ? { relayUrl: joinRelayUrl.trim() } : {}),
				...(joinRelayToken.trim() ? { relayToken: joinRelayToken.trim() } : {}),
			});
			if (!result.ok) {
				setError(result.error ?? '加入房间失败');
				return;
			}
			setGuestRoom(result.room ?? null);
			setGuest(result.guest ?? null);
			setNotice('已只读加入房间');
		} catch {
			setError('协作服务不可达，请稍后重试');
		} finally {
			setJoinLoading(false);
		}
	}, [displayName, guestId, joinLoading, joinPassphrase, joinRelayToken, joinRelayUrl, joinRoomId, send]);

	/** 离开房间 */
	const handleLeave = useCallback(async () => {
		if (joinLoading) {
			return;
		}
		setJoinLoading(true);
		setError(null);
		try {
			const result = await send({ action: 'leave', actorId: guestId });
			if (!result.ok) {
				setError(result.error ?? '离开房间失败');
				return;
			}
			setGuestRoom(null);
			setGuest(null);
			setNotice('已离开房间');
		} catch {
			setError('协作服务不可达，请稍后重试');
		} finally {
			setJoinLoading(false);
		}
	}, [guestId, joinLoading, send]);

	/** 复制房间号 */
	const handleCopyRoom = useCallback(async () => {
		if (!room) {
			return;
		}
		try {
			await navigator.clipboard.writeText(room.roomId);
			setNotice('房间号已复制');
		} catch {
			setNotice('复制失败，请手动选择房间号');
		}
	}, [room]);

	return (
		<section className="ref-settings-agent-card ref-settings-collab-card">
			<CollabHostSection
				sharing={sharing}
				room={room}
				passphrase={hostPassphrase}
				relayUrl={hostRelayUrl}
				relayToken={hostRelayToken}
				guests={guests}
				onChangePassphrase={setHostPassphrase}
				onChangeRelayUrl={setHostRelayUrl}
				onChangeRelayToken={setHostRelayToken}
				loading={hostLoading}
				onToggle={handleToggleShare}
				onCopyRoom={handleCopyRoom}
			/>
			<div className="ref-settings-collab-divider" />
			<CollabJoinSection
				guestRoom={guestRoom}
				guest={guest}
				roomId={joinRoomId}
				displayName={displayName}
				passphrase={joinPassphrase}
				relayUrl={joinRelayUrl}
				relayToken={joinRelayToken}
				loading={joinLoading}
				onChangeRoomId={setJoinRoomId}
				onChangeDisplayName={setDisplayName}
				onChangePassphrase={setJoinPassphrase}
				onChangeRelayUrl={setJoinRelayUrl}
				onChangeRelayToken={setJoinRelayToken}
				onJoin={handleJoin}
				onLeave={handleLeave}
			/>
			{guest && guestRoom ? (
				<>
					<div className="ref-settings-collab-divider" />
					<CollabSharedSessionView
						state={streamState}
						connection={connection}
						guests={[]}
						onReconnect={reconnect}
					/>
				</>
			) : null}
			{error ? <p className="ref-settings-collab-error">{error}</p> : null}
			{notice ? <p className="ref-settings-proxy-hint ref-settings-collab-notice">{notice}</p> : null}
		</section>
	);
}
