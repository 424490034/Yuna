/**
 * guest 共享会话流订阅：优先 IPC 推送流，连续失败后回落轮询；断线按有界退避重连。
 * 事件流走主进程 webContents.send 推送——attach 声明订阅（首帧补快照帧）、
 * 逐帧推送、detach 即退订；渲染层不建立按窗口常驻的 HTTP 流式连接
 * （Chromium same-origin 连接池 6 条且全窗口共享，常驻流会挤占 /api/** 请求）。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { IpcMainKey } from '../../../vendor/main/consts';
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

/** IPC 帧载荷（主进程推送，形状与旧 SSE 载荷一致） */
interface CollabIpcFrame {
	/** 订阅 id */
	streamId?: unknown;
	/** 内容载荷（{type:'frame',frame}） */
	payload?: unknown;
	/** 终局标记（订阅异常终止） */
	done?: unknown;
	/** 终局错误 */
	error?: unknown;
}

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

/** 渲染层 IPC 客户端消费面 */
interface CollabRendererIpc {
	/** 订阅主进程推送 */
	on(channel: string, listener: (...args: unknown[]) => void): (() => void) | undefined;
	/** 调用主进程处理器 */
	invokeMessage(channel: string, args?: unknown[]): Promise<unknown>;
	/** 取消订阅主进程推送 */
	off(channel: string, listener: (...args: unknown[]) => void): void;
}

/**
 * 取渲染层 IPC 客户端（非 Electron 环境返回 undefined）
 *
 * @returns IPC 客户端
 */
function getRendererIpc(): CollabRendererIpc | undefined {
	if (typeof window === 'undefined') {
		return undefined;
	}
	return (window as unknown as { electron?: { ipcRenderer?: CollabRendererIpc } }).electron?.ipcRenderer;
}

/** 订阅 id 自增序号（hook 实例内唯一） */
let collabStreamSequence = 0;

/** 解析帧载荷为 SSE 形状（IPC 载荷直接复用旧解析分支） */
function normalizeIpcPayload(payload: unknown): CollabSsePayload | null {
	if (!payload || typeof payload !== 'object') {
		return null;
	}
	const record = payload as { type?: unknown; code?: unknown; message?: unknown; frame?: unknown };
	if (record.type === 'frame' && record.frame) {
		return { type: 'frame', frame: record.frame as CollabHostFrame };
	}
	if (record.type === 'error' && typeof record.code === 'string' && typeof record.message === 'string') {
		return { type: 'error', code: record.code, message: record.message };
	}
	return null;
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

		/** IPC 推送流主循环（attach 成功后常驻消费，失败按退避重连并回落轮询） */
		const streamLoop = async (): Promise<void> => {
			while (!stopped) {
				const ipc = getRendererIpc();
				// info 非 Electron 环境（纯浏览器演示）：直接回落轮询
				if (!ipc) {
					await pollLoop();
					return;
				}
				controller = new AbortController();
				setConnection(failures === 0 ? 'connecting' : 'reconnecting');
				collabStreamSequence += 1;
				const nextStreamId = `collab#${collabStreamSequence}`;
				let attached = false;
				let unsubscribe: (() => void) | null = null;
				/** 等待下一帧或终局（由帧监听唤醒） */
				let wake: (() => void) | null = null;
				let streamFailed = false;
				const frameListener = (...frameArgs: unknown[]): void => {
					const frame = frameArgs[0] as CollabIpcFrame | undefined;
					if (!frame || frame.streamId !== nextStreamId) {
						return;
					}
					if (frame.done === true) {
						streamFailed = true;
					} else {
						const payload = normalizeIpcPayload(frame.payload);
						if (payload) {
							handlePayload(payload);
						}
					}
					const resolver = wake;
					wake = null;
					resolver?.();
				};
				try {
					unsubscribe = ipc.on(IpcMainKey.CollabEventsFrame, frameListener) ?? null;
					const result = await ipc.invokeMessage(IpcMainKey.CollabEventsAttach, [
						{ streamId: nextStreamId, token: options.connectionToken, roomId: stateRef.current.roomId },
					]);
					const attach = (result ?? {}) as { ok?: unknown; code?: unknown; message?: unknown };
					attached = attach.ok === true;
					if (stopped) {
						return;
					}
					if (!attached) {
						throw new Error(`collab-events-attach-${String(attach.code ?? 'failed')}`);
					}
					failures = 0;
					setConnection('connected');
					// info 常驻消费：等帧监听唤醒（收到帧或终局）， stopped 由 abort/清理打断
					for (;;) {
						if (stopped || controller.signal.aborted) {
							return;
						}
						if (streamFailed) {
							break;
						}
						await new Promise<void>(resolve => {
							wake = resolve;
						});
					}
				} catch {
					// info attach 失败计入失败次数，达到阈值后由外层回落轮询
				} finally {
					if (unsubscribe) {
						unsubscribe();
					}
					if (attached) {
						void ipc.invokeMessage(IpcMainKey.CollabEventsDetach, [nextStreamId]).catch(() => undefined);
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
