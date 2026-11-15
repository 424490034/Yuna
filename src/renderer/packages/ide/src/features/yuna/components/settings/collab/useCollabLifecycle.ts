/**
 * 协作卡片生命周期：挂载恢复房间状态与共享/加入期间的心跳。
 */
import { useEffect, useRef } from 'react';
import type {
	CollabGuestView,
	CollabRoomView,
	CollabRpcBody,
	CollabRpcResponse,
} from '../../../types/collabTypes';

/** 协作 RPC 发送函数 */
export type CollabSend = (body: CollabRpcBody) => Promise<CollabRpcResponse>;

/** 心跳间隔 */
const HEARTBEAT_MS = 30_000;

/** 挂载时恢复 host/guest 房间状态 */
export function useCollabRestore(input: {
	send: CollabSend;
	hostToken: string;
	guestToken: string;
	onHostRoom: (room: CollabRoomView) => void;
	onGuestRoom: (room: CollabRoomView, guest: CollabGuestView | null) => void;
}): void {
	const sendRef = useRef(input.send);
	sendRef.current = input.send;
	const onHostRef = useRef(input.onHostRoom);
	onHostRef.current = input.onHostRoom;
	const onGuestRef = useRef(input.onGuestRoom);
	onGuestRef.current = input.onGuestRoom;

	useEffect(() => {
		let cancelled = false;
		const restore = async (): Promise<void> => {
			try {
				if (input.hostToken) {
					const hostStatus = await sendRef.current({
						action: 'status',
						connectionToken: input.hostToken,
					});
					if (cancelled) {
						return;
					}
					if (hostStatus.ok && hostStatus.role === 'host' && hostStatus.room) {
						onHostRef.current(hostStatus.room);
						return;
					}
				}
				if (!input.guestToken) {
					return;
				}
				const guestStatus = await sendRef.current({
					action: 'status',
					connectionToken: input.guestToken,
				});
				if (cancelled || !guestStatus.ok || guestStatus.role !== 'guest' || !guestStatus.room) {
					return;
				}
				onGuestRef.current(guestStatus.room, guestStatus.guest ?? null);
			} catch {
				// 首次打开时服务不可达不打扰用户，由操作按钮再提示
			}
		};
		void restore();
		return () => {
			cancelled = true;
		};
	}, [input.guestToken, input.hostToken]);
}

/** 共享/加入期间定时发送状态心跳并回调失效 */
export function useCollabHeartbeat(input: {
	send: CollabSend;
	active: boolean;
	connectionToken: string;
	onLost: () => void;
	/** 心跳成功时的状态回调（host 用于刷新 guest 列表） */
	onStatus?: (response: CollabRpcResponse) => void;
}): void {
	const sendRef = useRef(input.send);
	sendRef.current = input.send;
	const lostRef = useRef(input.onLost);
	lostRef.current = input.onLost;
	const statusRef = useRef(input.onStatus);
	statusRef.current = input.onStatus;

	useEffect(() => {
		if (!input.active || !input.connectionToken) {
			return;
		}
		const timer = setInterval(() => {
			void sendRef
				.current({ action: 'status', connectionToken: input.connectionToken })
				.then((response) => {
					if (!response.ok) {
						lostRef.current();
						return;
					}
					statusRef.current?.(response);
				})
				.catch(() => undefined);
		}, HEARTBEAT_MS);
		return () => clearInterval(timer);
	}, [input.active, input.connectionToken]);
}
