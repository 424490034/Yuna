/**
 * guest 密钥预载 hook：房间号、relay 地址与口令齐备时自动预取密钥。
 * 预取失败或超时不阻塞进房，仅提示用户手动输入口令后继续加入。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CollabRpcBody, CollabRpcResponse } from '../../../types/collabTypes';

/** 预载状态 */
export type CollabGuestKeyPreloadStatus = 'idle' | 'loading' | 'ready' | 'failed';

/** 预载 hook 状态 */
export interface CollabGuestKeyPreloadState {
	/** 预载状态 */
	status: CollabGuestKeyPreloadStatus;
	/** 错误分类 */
	code: string | null;
	/** 错误提示 */
	error: string | null;
	/** 重试预载 */
	retry: () => void;
	/** 取消预载并回到空闲 */
	cancel: () => void;
}

/** guest 密钥预载 hook 入参 */
export interface CollabGuestKeyPreloadOptions {
	/** 是否启用（未进房时启用） */
	active: boolean;
	/** 房间标识 */
	roomId: string;
	/** relay 地址 */
	relayUrl: string;
	/** relay 令牌 */
	relayToken: string;
	/** 房间口令 */
	passphrase: string;
	/** 协作 RPC 发送函数 */
	send: (body: CollabRpcBody) => Promise<CollabRpcResponse>;
}

/** 输入变化后的预载防抖延迟 */
const PRELOAD_DEBOUNCE_MS = 300;

/** guest 密钥预载 hook */
export function useCollabGuestKeyPreload(
	options: CollabGuestKeyPreloadOptions,
): CollabGuestKeyPreloadState {
	const { active, roomId, relayUrl, relayToken, passphrase } = options;
	const [status, setStatus] = useState<CollabGuestKeyPreloadStatus>('idle');
	const [code, setCode] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [tick, setTick] = useState(0);
	const sendRef = useRef(options.send);
	sendRef.current = options.send;
	const bodyRef = useRef<CollabRpcBody | null>(null);
	const keyRef = useRef('');
	const requestRef = useRef(0);
	const retryForcedRef = useRef(false);

	/** 取消当前预载请求（当前窗口内） */
	const cancelInFlight = useCallback(() => {
		const body = bodyRef.current;
		bodyRef.current = null;
		if (!body) {
			return;
		}
		void sendRef
			.current({
				action: 'cancel-preload',
				...(body.roomId ? { roomId: body.roomId } : {}),
				...(body.relayUrl ? { relayUrl: body.relayUrl } : {}),
				...(body.relayToken ? { relayToken: body.relayToken } : {}),
				...(body.passphrase ? { passphrase: body.passphrase } : {}),
			})
			.catch(() => undefined);
	}, []);

	/** 手动重试：跳过相同凭证去重，强制重新预取 */
	const retry = useCallback(() => {
		retryForcedRef.current = true;
		setTick(value => value + 1);
	}, []);

	/** 手动取消预载 */
	const cancel = useCallback(() => {
		requestRef.current += 1;
		cancelInFlight();
		keyRef.current = '';
		retryForcedRef.current = false;
		setStatus('idle');
		setCode(null);
		setError(null);
	}, [cancelInFlight]);

	useEffect(() => {
		const trimmedRoom = roomId.trim();
		const trimmedRelay = relayUrl.trim();
		const trimmedToken = relayToken.trim();
		const trimmedPass = passphrase.trim();
		if (!active || !trimmedRoom || !trimmedRelay || !trimmedPass) {
			requestRef.current += 1;
			cancelInFlight();
			keyRef.current = '';
			retryForcedRef.current = false;
			setStatus('idle');
			setCode(null);
			setError(null);
			return;
		}
		const key = `${trimmedRelay}|${trimmedToken}|${trimmedRoom}|${trimmedPass}`;
		const forced = retryForcedRef.current;
		if (keyRef.current === key && !forced) {
			return;
		}
		retryForcedRef.current = false;
		requestRef.current += 1;
		cancelInFlight();
		/** 发起预载请求 */
		const start = (): void => {
			keyRef.current = key;
			const body: CollabRpcBody = {
				action: 'preload-key',
				roomId: trimmedRoom,
				relayUrl: trimmedRelay,
				...(trimmedToken ? { relayToken: trimmedToken } : {}),
				passphrase: trimmedPass,
			};
			bodyRef.current = body;
			const requestId = requestRef.current + 1;
			requestRef.current = requestId;
			setStatus('loading');
			setCode(null);
			setError(null);
			void sendRef
				.current(body)
				.then(response => {
					if (requestId !== requestRef.current) {
						return;
					}
					bodyRef.current = null;
					if (response.ok) {
						setStatus('ready');
						setCode(null);
						setError(null);
						return;
					}
					setStatus('failed');
					setCode(response.code ?? null);
					setError(response.error ?? null);
				})
				.catch(() => {
					if (requestId !== requestRef.current) {
						return;
					}
					bodyRef.current = null;
					setStatus('failed');
					setCode('unreachable');
					setError(null);
				});
		};
		if (forced) {
			start();
			return;
		}
		setStatus('loading');
		setCode(null);
		setError(null);
		const timer = setTimeout(start, PRELOAD_DEBOUNCE_MS);
		return () => clearTimeout(timer);
	}, [active, roomId, relayUrl, relayToken, passphrase, tick, cancelInFlight]);

	return { status, code, error, retry, cancel };
}
