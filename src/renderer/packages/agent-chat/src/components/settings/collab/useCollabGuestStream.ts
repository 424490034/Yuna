/**
 * guest 共享会话流订阅：优先 SSE，连续失败后回落轮询；断线按有界退避重连。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getServePort } from '../../../vendor/renderer/packages/ide/src/config/setupAxios';
import type { CollabHostFrame, CollabRpcBody, CollabRpcResponse } from '../../../types/collabTypes';
import {
	applyCollabFrame,
	applyCollabFrames,
	createCollabStreamState,
	type CollabStreamState,
} from './collabStreamModel';

/** 连接状态 */
export type CollabStreamConnection = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'error';

/** 协作 RPC 发送函数 */
export type CollabStreamSend = (body: CollabRpcBody) => Promise<CollabRpcResponse>;

/** SSE 帧载荷 */
interface CollabSseFramePayload {
	/** 载荷类型 */
	type: 'frame';
	/** 协作帧 */
	frame: CollabHostFrame;
}

/** SSE 错误载荷 */
interface CollabSseErrorPayload {
	/** 载荷类型 */
	type: 'error';
	/** 错误码 */
	code: string;
	/** 错误描述 */
	message: string;
}

/** SSE 载荷联合 */
type CollabSsePayload = CollabSseFramePayload | CollabSseErrorPayload;

/** 流式失败多少次后回落轮询 */
const SSE_MAX_FAILURES = 3;

/** 轮询间隔 */
const POLL_INTERVAL_MS = 2_000;

/** 重连最大退避 */
const RECONNECT_MAX_MS = 15_000;

/** SSE 端点绝对地址 */
function buildEventsUrl(): string {
	return `http://127.0.0.1:${getServePort()}/api/ide/collab/events`;
}

/** 解析 SSE 事件块 */
function parseSseBlock(block: string): CollabSsePayload | null {
	const dataLines: string[] = [];
	for (const rawLine of block.split('\n')) {
		const line = rawLine.replace(/\r$/, '');
		if (line.startsWith('data:')) {
			dataLines.push(line.slice(5).trimStart());
		}
	}
	if (dataLines.length === 0) {
		return null;
	}
	try {
		return JSON.parse(dataLines.join('\n')) as CollabSsePayload;
	} catch {
		return null;
	}
}

/** guest 共享会话流 hook */
export function useCollabGuestStream(options: {
	/** 服务端签发的连接令牌 */
	connectionToken: string;
	/** 是否启用（已加入房间） */
	active: boolean;
	/** 协作 RPC 发送函数 */
	send: CollabStreamSend;
}): {
	/** 流状态 */
	state: CollabStreamState;
	/** 连接状态 */
	connection: CollabStreamConnection;
	/** 手动重连 */
	reconnect: () => void;
} {
	const [state, setState] = useState<CollabStreamState>(() => createCollabStreamState());
	const [connection, setConnection] = useState<CollabStreamConnection>('idle');
	const [tick, setTick] = useState(0);
	const sendRef = useRef(options.send);
	sendRef.current = options.send;
	const stateRef = useRef(state);
	stateRef.current = state;
	const cursorRef = useRef(0);

	/** 手动重连 */
	const reconnect = useCallback(() => {
		setTick(value => value + 1);
	}, []);

	useEffect(() => {
		if (!options.active || !options.connectionToken) {
			setConnection('idle');
			return;
		}
		let stopped = false;
		let controller = new AbortController();
		let waitTimer: ReturnType<typeof setTimeout> | null = null;
		let resolveWait: (() => void) | null = null;
		let failures = 0;
		let resyncing = false;

		/** 等待指定毫秒（可被清理打断） */
		const wait = (ms: number): Promise<void> =>
			new Promise(resolve => {
				resolveWait = resolve;
				waitTimer = setTimeout(() => {
					waitTimer = null;
					resolveWait = null;
					resolve();
				}, ms);
			});

		/** 应用一批帧 */
		const apply = (frames: readonly CollabHostFrame[]): void => {
			if (stopped || frames.length === 0) {
				return;
			}
			setState(prev => {
				const next = applyCollabFrames(prev, frames);
				stateRef.current = next;
				return next;
			});
		};

		/** 应用单帧 */
		const applyOne = (frame: CollabHostFrame): void => {
			setState(prev => {
				const next = applyCollabFrame(prev, frame);
				stateRef.current = next;
				return next;
			});
		};

		/** 主动请求快照重建 */
		const triggerResync = async (): Promise<void> => {
			if (resyncing || stopped) {
				return;
			}
			resyncing = true;
			try {
				const response = await sendRef.current({
					action: 'resync',
					connectionToken: options.connectionToken,
				});
				if (response.ok && response.frames) {
					apply(response.frames);
				}
				if (typeof response.nextCursor === 'number') {
					cursorRef.current = response.nextCursor;
				}
			} catch {
				// 重同步失败由下一次流式连接继续尝试
			} finally {
				resyncing = false;
			}
		};

		/** 处理 SSE 载荷 */
		const handlePayload = (payload: CollabSsePayload): void => {
			if (payload.type === 'error') {
				applyOne({
					v: 1,
					sessionId: stateRef.current.sessionId,
					seq: stateRef.current.lastSeq,
					t: 'error',
					code: payload.code,
					message: payload.message,
				});
				return;
			}
			if (!payload.frame) {
				return;
			}
			applyOne(payload.frame);
			if (payload.frame.t === 'error' && payload.frame.resync) {
				void triggerResync();
			}
		};

		/** 轮询回退 */
		const pollLoop = async (): Promise<void> => {
			setConnection('reconnecting');
			while (!stopped) {
				try {
					const response = await sendRef.current({
						action: 'poll',
						connectionToken: options.connectionToken,
						afterSeq: stateRef.current.lastSeq,
						ackCursor: cursorRef.current,
					});
					if (stopped) {
						return;
					}
					if (!response.ok) {
						setConnection('error');
					} else {
						setConnection('connected');
						if (response.frames) {
							apply(response.frames);
						}
						if (typeof response.nextCursor === 'number') {
							cursorRef.current = response.nextCursor;
						}
					}
				} catch {
					if (!stopped) {
						setConnection('error');
					}
				}
				await wait(POLL_INTERVAL_MS);
			}
		};

		/** SSE 主循环 */
		const streamLoop = async (): Promise<void> => {
			while (!stopped) {
				controller = new AbortController();
				setConnection(failures === 0 ? 'connecting' : 'reconnecting');
				try {
					const response = await fetch(buildEventsUrl(), {
						signal: controller.signal,
						headers: {
							Accept: 'text/event-stream',
							'X-Collab-Token': options.connectionToken,
							...(stateRef.current.roomId ? { 'X-Collab-Room': stateRef.current.roomId } : {}),
						},
					});
					if (!response.ok || !response.body) {
						throw new Error(`collab-events-http-${response.status}`);
					}
					const contentType = response.headers.get('content-type') ?? '';
					if (!contentType.includes('text/event-stream')) {
						throw new Error('collab-events-not-sse');
					}
					if (stopped) {
						return;
					}
					failures = 0;
					setConnection('connected');
					const reader = response.body.getReader();
					const decoder = new TextDecoder();
					let buffer = '';
					for (;;) {
						const { done, value } = await reader.read();
						if (done) {
							break;
						}
						buffer += decoder.decode(value, { stream: true });
						let separator = buffer.indexOf('\n\n');
						while (separator >= 0) {
							const block = buffer.slice(0, separator);
							buffer = buffer.slice(separator + 2);
							const payload = parseSseBlock(block);
							if (payload) {
								handlePayload(payload);
							}
							separator = buffer.indexOf('\n\n');
						}
					}
					if (buffer.trim()) {
						const payload = parseSseBlock(buffer);
						if (payload) {
							handlePayload(payload);
						}
					}
				} catch {
					if (stopped || controller.signal.aborted) {
						return;
					}
				}
				if (stopped) {
					return;
				}
				failures += 1;
				if (failures >= SSE_MAX_FAILURES) {
					await pollLoop();
					return;
				}
				setConnection('reconnecting');
				const delay = Math.min(1000 * 2 ** (failures - 1), RECONNECT_MAX_MS);
				await wait(delay);
			}
		};

		setState(createCollabStreamState());
		stateRef.current = createCollabStreamState();
		cursorRef.current = 0;
		void streamLoop();

		return () => {
			stopped = true;
			controller.abort();
			if (waitTimer) {
				clearTimeout(waitTimer);
				waitTimer = null;
			}
			resolveWait?.();
			resolveWait = null;
		};
	}, [options.active, options.connectionToken, tick]);

	return { state, connection, reconnect };
}
