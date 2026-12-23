/**
 * 协作会话共享卡片：放在智能体设置「团队」tab 顶部。
 * host 开关创建/停止本地房间；guest 输入房间号只读加入。
 */
import { useCallback, useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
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
import { COLLAB_GUEST_ID_KEY, COLLAB_GUEST_TOKEN_KEY, COLLAB_HOST_TOKEN_KEY, ensureCollabId, readCollabToken, writeCollabToken } from './collab/collabIds';
import { useCollabGuestKeyPreload } from './collab/useCollabGuestKeyPreload';
import { useCollabGuestStream } from './collab/useCollabGuestStream';
import { useCollabHeartbeat, useCollabRestore } from './collab/useCollabLifecycle';
import { useCollabWriteToken } from './collab/useCollabWriteToken';

interface SettingsCollabShareCardProps {
	/** 当前线程标识（host 共享目标） */
	threadId?: string;
}

/** 协作会话共享卡片 */
export function SettingsCollabShareCard({ threadId }: SettingsCollabShareCardProps) {
	const { t } = useI18n();
	const [, fetch] = useCollabRpc();
	const [guestId] = useState(() => ensureCollabId(COLLAB_GUEST_ID_KEY));
	const [hostToken, setHostToken] = useState(() => readCollabToken(COLLAB_HOST_TOKEN_KEY));
	const [guestToken, setGuestToken] = useState(() => readCollabToken(COLLAB_GUEST_TOKEN_KEY));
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
	const [hostWriteToken, setHostWriteToken] = useState('');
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
		hostToken,
		guestToken,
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
		connectionToken: hostToken,
		onLost: () => {
			setSharing(false);
			setRoom(null);
			setGuests([]);
			setHostToken('');
			writeCollabToken(COLLAB_HOST_TOKEN_KEY, '');
		},
		onStatus: (response) => {
			setGuests(response.guests ?? []);
		},
	});

	/** 写令牌安全文案（禁止拼接令牌与原始错误） */
	const writeTokenMessages = useMemo(
		() => ({
			required: t('settings.collab.writeToken.errorRequired'),
			failed: t('settings.collab.writeToken.errorFailed'),
			unreachable: t('settings.collab.writeToken.errorUnreachable'),
		}),
		[t],
	);

	// guest 写令牌输入与提交（令牌仅当前组件状态，不落盘）
	const {
		token: writeToken,
		loading: writeTokenLoading,
		submitted: writeTokenSubmitted,
		error: writeTokenError,
		setToken: setWriteToken,
		submit: submitWriteToken,
		reset: resetWriteToken,
	} = useCollabWriteToken({
		connectionToken: guestToken,
		send,
		messages: writeTokenMessages,
	});

	// 进房前预取 guest 密钥，失败仅提示不阻塞加入
	const { status: keyPreloadStatus, retry: retryKeyPreload } = useCollabGuestKeyPreload({
		active: !guest && !guestRoom,
		roomId: joinRoomId,
		relayUrl: joinRelayUrl,
		relayToken: joinRelayToken,
		passphrase: joinPassphrase,
		send,
	});

	// guest 加入期间心跳并确认房间仍存活
	useCollabHeartbeat({
		send,
		active: Boolean(guest),
		connectionToken: guestToken,
		onLost: () => {
			setGuest(null);
			setGuestRoom(null);
			setGuestToken('');
			resetWriteToken();
			writeCollabToken(COLLAB_GUEST_TOKEN_KEY, '');
		},
	});

	// guest 加入后订阅共享内容流（SSE 优先，失败回落轮询）
	const { state: streamState, connection, reconnect } = useCollabGuestStream({
		connectionToken: guestToken,
		active: Boolean(guest),
		send,
	});

	/** 是否展示写权限入口：仅远端 v3 guest 且宿主要求写权限或已授权 */
	const writeTokenVisible = useMemo(
		() =>
			Boolean(guest) &&
			guest?.relayGuest === true &&
			streamState.protocolVersion >= 3 &&
			(streamState.writeTokenRequired || streamState.writeAccessGranted),
		[guest, streamState.protocolVersion, streamState.writeAccessGranted, streamState.writeTokenRequired],
	);

	/** 切换 host 共享状态 */
	const handleToggleShare = useCallback(async () => {
		if (hostLoading) {
			return;
		}
		setError(null);
		setNotice(null);
		if (!sharing && !threadId) {
			setError(t('settings.collab.card.noSession'));
			return;
		}
		setHostLoading(true);
		try {
			const result = await send(
				sharing
					? { action: 'stop', connectionToken: hostToken }
					: {
							action: 'create',
							sessionId: threadId,
							readOnly: true,
							scope: 'session',
							...(hostPassphrase.trim() ? { passphrase: hostPassphrase.trim() } : {}),
							...(hostRelayUrl.trim() ? { relayUrl: hostRelayUrl.trim() } : {}),
							...(hostRelayToken.trim() ? { relayToken: hostRelayToken.trim() } : {}),
							...(hostWriteToken.trim() ? { writeToken: hostWriteToken.trim() } : {}),
						}
			);
			if (!result.ok) {
				setError(result.error ?? t('settings.collab.card.createFailed'));
				return;
			}
			if (sharing) {
				setSharing(false);
				setRoom(null);
				setGuests([]);
				setHostToken('');
				setHostWriteToken('');
				writeCollabToken(COLLAB_HOST_TOKEN_KEY, '');
				setNotice(t('settings.collab.card.stopped'));
				return;
			}
			if (!result.connectionToken) {
				setError(t('settings.collab.card.createFailed'));
				return;
			}
			setHostToken(result.connectionToken);
			writeCollabToken(COLLAB_HOST_TOKEN_KEY, result.connectionToken);
			setSharing(true);
			setRoom(result.room ?? null);
			setGuests([]);
			// 写令牌已交给主进程内存持有，界面不再保留
			setHostWriteToken('');
			setNotice(t('settings.collab.card.started'));
			const status = await send({ action: 'status', connectionToken: result.connectionToken });
			if (status.ok) {
				setGuests(status.guests ?? []);
				if (status.room) {
					setRoom(status.room);
				}
			}
		} catch {
			setError(t('settings.collab.card.unreachable'));
		} finally {
			setHostLoading(false);
		}
	}, [hostLoading, hostPassphrase, hostRelayToken, hostRelayUrl, hostWriteToken, hostToken, send, sharing, t, threadId]);

	/** 只读加入房间 */
	const handleJoin = useCallback(async () => {
		if (joinLoading) {
			return;
		}
		const roomId = joinRoomId.trim();
		setError(null);
		setNotice(null);
		if (!roomId) {
			setError(t('settings.collab.card.roomRequired'));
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
				setError(result.error ?? t('settings.collab.card.joinFailed'));
				return;
			}
			if (!result.connectionToken) {
				setError(t('settings.collab.card.joinFailed'));
				return;
			}
			setGuestToken(result.connectionToken);
			writeCollabToken(COLLAB_GUEST_TOKEN_KEY, result.connectionToken);
			setGuestRoom(result.room ?? null);
			setGuest(result.guest ?? null);
			resetWriteToken();
			setNotice(t('settings.collab.card.joined'));
		} catch {
			setError(t('settings.collab.card.unreachable'));
		} finally {
			setJoinLoading(false);
		}
	}, [displayName, guestId, joinLoading, joinPassphrase, joinRelayToken, joinRelayUrl, joinRoomId, resetWriteToken, send, t]);

	/** 离开房间 */
	const handleLeave = useCallback(async () => {
		if (joinLoading) {
			return;
		}
		setJoinLoading(true);
		setError(null);
		try {
			const result = await send({ action: 'leave', connectionToken: guestToken });
			if (!result.ok) {
				setError(result.error ?? t('settings.collab.card.leaveFailed'));
				return;
			}
			setGuestRoom(null);
			setGuest(null);
			setGuestToken('');
			resetWriteToken();
			writeCollabToken(COLLAB_GUEST_TOKEN_KEY, '');
			setNotice(t('settings.collab.card.left'));
		} catch {
			setError(t('settings.collab.card.unreachable'));
		} finally {
			setJoinLoading(false);
		}
	}, [guestToken, joinLoading, resetWriteToken, send, t]);

	/** 提交 guest 写令牌（提交中由 hook 内部节流） */
	const handleSubmitWriteToken = useCallback(() => {
		void submitWriteToken();
	}, [submitWriteToken]);

	/** 复制房间号 */
	const handleCopyRoom = useCallback(async () => {
		if (!room) {
			return;
		}
		try {
			await navigator.clipboard.writeText(room.roomId);
			setNotice(t('settings.collab.card.copied'));
		} catch {
			setNotice(t('settings.collab.card.copyFailed'));
		}
	}, [room, t]);

	return (
		<section className="ref-settings-agent-card ref-settings-collab-card">
			<CollabHostSection
				sharing={sharing}
				room={room}
				passphrase={hostPassphrase}
				relayUrl={hostRelayUrl}
				relayToken={hostRelayToken}
				writeToken={hostWriteToken}
				guests={guests}
				onChangePassphrase={setHostPassphrase}
				onChangeRelayUrl={setHostRelayUrl}
				onChangeRelayToken={setHostRelayToken}
				onChangeWriteToken={setHostWriteToken}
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
				writeToken={writeToken}
				writeTokenVisible={writeTokenVisible}
				writeTokenLoading={writeTokenLoading}
				writeTokenGranted={streamState.writeAccessGranted}
				writeTokenSubmitted={writeTokenSubmitted}
				writeTokenError={writeTokenError}
				onChangeWriteToken={setWriteToken}
				onSubmitWriteToken={handleSubmitWriteToken}
				onJoin={handleJoin}
				onLeave={handleLeave}
				preloadStatus={keyPreloadStatus}
				onRetryPreload={retryKeyPreload}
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
