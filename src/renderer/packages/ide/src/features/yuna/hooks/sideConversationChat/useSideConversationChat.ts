/**
 * 侧边对话单 Tab 流式会话 Hook
 *
 * 设计约束（订阅隔离）：绝不调用 useStreamingChat / useThreads，也不写全局 streamingStore。
 * 每个 Tab 实例自带本地流式槽（sideLiveStreamStore），流式事件经线程过滤后写入本地槽，
 * 多 Tab / 主对话并行流式互不干扰。
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import type { ComposerSegment } from '../../utils/composerSegments';
import { userMessageToSegments } from '../../utils/composerSegments';
import { segmentsToParts } from '../../utils/messageParts';
import {
	applyLiveAgentChatPayload,
	type LiveAgentChatPayload,
} from '../../utils/liveAgentBlocks';
import type { TFunction } from '../../i18n';
import type { UserModelEntry } from '../../utils/modelCatalog';
import type { ChatMessage } from '../../types/threadTypes';
import { useSideLiveStore, type SideLiveState } from './sideLiveStreamStore';

/** 依赖注入（宿主从 context 取值后传入，保证 jest 可测） */
export interface SideConversationChatDeps {
	/** i18n 翻译函数 */
	t: TFunction;
	/** 全局默认模型 id */
	defaultModel: string;
	/** 模型目录条目（面板模型选择器数据源） */
	modelEntries: UserModelEntry[];
	/** 当前会话级模型覆盖（空 = 回落默认模型） */
	currentThreadModelId?: string;
}

/** hook 入参（字段超过 3 个统一对象入参） */
export interface UseSideConversationChatInput {
	/** 窗口 shell（invoke / subscribeChat） */
	shell: NonNullable<Window['yunaShell']> | undefined;
	/** 本 Tab 绑定的侧边线程 id（null = 未挂载） */
	threadId: string | null;
	/** 宿主注入依赖 */
	deps: SideConversationChatDeps;
	/** 是否处于激活（非激活 Tab 暂停 store 订阅，避免隐藏态逐 token 重渲染） */
	active?: boolean;
}

/** 对外暴露的会话控制面 */
export interface SideConversationChatApi {
	/** 本线程消息列表（挂载加载 + done 后刷新 + 乐观追加） */
	messages: ChatMessage[];
	/** 本 Tab 实时流式状态（side store 快照） */
	liveStream: SideLiveState;
	/** 是否正在等待/流式回复 */
	isStreaming: boolean;
	/** 发送一条用户消息 */
	send: (text: string, opts?: { segments?: ComposerSegment[] }) => Promise<void>;
	/** 续跑最近一轮（不追加用户消息；chat:continue + nonce 登记） */
	continueTurn: () => Promise<void>;
	/** 重新拉取本线程落库消息（回退/撤销后刷新） */
	reload: () => Promise<void>;
	/** 中止当前线程流 */
	stop: () => Promise<void>;
}

/** IPC 流式事件宽松形状（字段全 unknown，按需窄化） */
type ChatEvent = Record<string, unknown>;

/** 读字符串字段 */
const asString = (v: unknown): string => (typeof v === 'string' ? v : '');

/**
 * useSideConversationChat：单个侧边 Tab 的独立流式会话
 * @param input 入参（shell / threadId / deps / active）
 */
export function useSideConversationChat(input: UseSideConversationChatInput): SideConversationChatApi {
	/** 解构入参，active 缺省视为激活 */
	const { shell, threadId, deps, active = true } = input;
	/** 本 Tab 流式槽（实例级外部存储） */
	const liveStore = useSideLiveStore();
	/** 消息列表本地态 */
	const [messages, setMessages] = useState<ChatMessage[]>([]);
	/** 消息列表归属线程（乐观追加前先绑定） */
	const msgThreadIdRef = useRef<string | null>(null);
	/** 当前活跃线程镜像（异步回调守卫，防切 Tab 后旧回包落盘） */
	const activeRef = useRef<string | null>(threadId);
	/** in-flight 路由表（仅本线程） */
	const inFlightRef = useRef<Set<string>>(new Set());
	/** 每线程流式 nonce（事件核对用） */
	const nonceRef = useRef<Map<string, number>>(new Map());
	/** 等待回复标记 */
	const [isStreaming, setIsStreaming] = useState(false);
	/** 等待标记镜像（send 守卫用，避免闭包过期） */
	const awaitingRef = useRef(false);

	/** 订阅器：非激活时返回空订阅，隐藏 Tab 不因逐 token 更新重渲染 */
	const subscribeLive = useCallback(
		(cb: () => void): (() => void) => (active ? liveStore.subscribe(cb) : () => undefined),
		[active, liveStore]
	);
	/** 流式快照（useSyncExternalStore 订阅 side store） */
	const liveStream = useSyncExternalStore(subscribeLive, liveStore.getSnapshot);
	/** 切回可见时立即发布挂起快照，避免恢复后停在旧帧 */
	useEffect(() => {
		if (active) {
			liveStore.flushNow();
		}
	}, [active, liveStore]);

	/**
	 * 拉取线程消息（activeRef 守卫：仅当线程仍是当前 Tab 绑定线程时落盘）
	 */
	const loadMessages = useCallback(
		async (id: string): Promise<void> => {
			if (!shell) {
				return;
			}
			const res = (await shell.invoke('threads:messages', id)) as
				| { ok?: boolean; messages?: ChatMessage[] }
				| null
				| undefined;
			if (activeRef.current !== id) {
				return;
			}
			const msgs = Array.isArray(res?.messages) ? res.messages : [];
			setMessages(msgs);
			msgThreadIdRef.current = id;
		},
		[shell]
	);

	/**
	 * 回合终态收敛：清 in-flight / 等待标记 / 流式槽，并重新拉取落库消息
	 */
	const finalizeTurn = useCallback(
		(id: string): void => {
			inFlightRef.current.delete(id);
			awaitingRef.current = false;
			setIsStreaming(false);
			liveStore.reset();
			void loadMessages(id);
		},
		[liveStore, loadMessages]
	);

	/**
	 * 流式事件处理器：线程过滤 + nonce 核对后写本地槽（绝不触全局 streamingStore）
	 * info 外部发起的轮次（宿主/其他进程直发线程）没有本 hook 的 send 前置：
	 * info 首个内容事件到达时自动进入等待态，done/error 统一收敛
	 */
	const handleChatEvent = useCallback(
		(raw: unknown): void => {
			const ev = (raw ?? {}) as ChatEvent;
			const type = asString(ev.type);
			const evThreadId = asString(ev.threadId);
			if (!threadId || evThreadId !== threadId) {
				return;
			}
			// info nonce 核对：在途回合丢弃过期/他线程序列；
			// info 外部轮（宿主/其他进程直发）未在本 hook 登记 nonce，非在途时采纳其序列后接受
			if (ev.streamNonce != null) {
				const local = nonceRef.current.get(evThreadId);
				if (local !== Number(ev.streamNonce)) {
					if (awaitingRef.current) {
						return;
					}
					nonceRef.current.set(evThreadId, Number(ev.streamNonce));
				}
			}

			// info 外部轮自动进入等待态（本 hook 未发起 send/continue 时）
			if (!awaitingRef.current && type !== 'done' && type !== 'error') {
				awaitingRef.current = true;
				setIsStreaming(true);
			}

			if (type === 'delta') {
				const text = asString(ev.text);
				liveStore.update('text', (prev) => prev + text);
				liveStore.update('blocks', (b) => applyLiveAgentChatPayload(b, { type: 'delta', text }));
				return;
			}
			if (type === 'thinking_delta') {
				const text = asString(ev.text);
				liveStore.update('thinking', (prev) => prev + text);
				liveStore.update('blocks', (b) =>
					applyLiveAgentChatPayload(b, { type: 'thinking_delta', text })
				);
				return;
			}
			if (type === 'tool_input_delta') {
				const preview = {
					name: asString(ev.name),
					partialJson: asString(ev.partialJson),
					index: Number(ev.index ?? 0),
				};
				liveStore.update('toolPreview', preview);
				liveStore.update('blocks', (b) =>
					applyLiveAgentChatPayload(b, { type: 'tool_input_delta', ...preview })
				);
				return;
			}
			if (type === 'tool_call') {
				liveStore.update('blocks', (b) =>
					applyLiveAgentChatPayload(b, {
						type: 'tool_call',
						name: asString(ev.name),
						args: asString(ev.args),
						toolCallId: asString(ev.toolCallId),
					})
				);
				return;
			}
			if (type === 'tool_result') {
				liveStore.update('blocks', (b) =>
					applyLiveAgentChatPayload(b, {
						type: 'tool_result',
						name: asString(ev.name),
						result: asString(ev.result),
						success: ev.success === true,
						toolCallId: asString(ev.toolCallId),
					})
				);
				return;
			}
			if (type === 'tool_progress') {
				const payload: LiveAgentChatPayload = {
					type: 'tool_progress',
					name: asString(ev.name),
					phase: asString(ev.phase),
					...(typeof ev.detail === 'string' && ev.detail ? { detail: ev.detail } : {}),
				};
				liveStore.update('blocks', (b) => applyLiveAgentChatPayload(b, payload));
				return;
			}

			// info 终态：done/error 均收敛本地回合（done 无 nonce 也接受，与主链路语义一致）
			if (type === 'done' || type === 'error') {
				if (type === 'error') {
					const msg = asString(ev.message) || '流式回复失败';
					setMessages((prev) => [
						...prev,
						{ role: 'assistant', content: `错误：${msg}`, status: 'failed' },
					]);
				}
				finalizeTurn(evThreadId);
			}
		},
		[threadId, liveStore, finalizeTurn]
	);

	// info 订阅 shell 流式事件（卸载退订）
	useEffect(() => {
		if (!shell?.subscribeChat) {
			return undefined;
		}
		return shell.subscribeChat(handleChatEvent);
	}, [shell, handleChatEvent]);

	// info 挂载/线程切换：重置本地回合态并加载消息
	useEffect(() => {
		activeRef.current = threadId;
		if (!threadId) {
			return;
		}
		liveStore.reset();
		awaitingRef.current = false;
		setIsStreaming(false);
		void loadMessages(threadId);
	}, [threadId, liveStore, loadMessages]);

	/**
	 * 发送一条用户消息：乐观追加 + chat:send（本地 nonce 登记，不写全局 store）
	 */
	const send = useCallback(
		async (text: string, opts?: { segments?: ComposerSegment[] }): Promise<void> => {
			const id = activeRef.current;
			if (!shell || !id || !text.trim() || awaitingRef.current) {
				return;
			}
			const nonce = (nonceRef.current.get(id) ?? 0) + 1;
			nonceRef.current.set(id, nonce);
			inFlightRef.current.add(id);
			awaitingRef.current = true;
			setIsStreaming(true);
			liveStore.reset();
			setMessages((prev) => [...prev, { role: 'user', content: text }]);
			msgThreadIdRef.current = id;
			const segments = opts?.segments ?? userMessageToSegments(text);
			await shell.invoke('chat:send', {
				threadId: id,
				text,
				parts: segmentsToParts(segments),
				mode: 'agent',
				modelId: deps.currentThreadModelId || deps.defaultModel,
				streamNonce: nonce,
			});
		},
		[shell, liveStore, deps.defaultModel, deps.currentThreadModelId]
	);

	/**
	 * 中止当前线程流：chat:abort + 本地回合收敛
	 */
	const stop = useCallback(async (): Promise<void> => {
		const id = activeRef.current;
		if (!shell || !id) {
			return;
		}
		await shell.invoke('chat:abort', id);
		finalizeTurn(id);
	}, [shell, finalizeTurn]);

	/**
	 * 续跑最近一轮：不追加用户消息（chat:continue + 本地 nonce 登记）
	 * info 与主对话 continueTurn 同语义；在途时由调用方禁用，此处 nonce 兜底防串
	 */
	const continueTurn = useCallback(async (): Promise<void> => {
		const id = activeRef.current;
		if (!shell || !id || awaitingRef.current) {
			return;
		}
		const nonce = (nonceRef.current.get(id) ?? 0) + 1;
		nonceRef.current.set(id, nonce);
		inFlightRef.current.add(id);
		awaitingRef.current = true;
		setIsStreaming(true);
		liveStore.reset();
		await shell.invoke('chat:continue', {
			threadId: id,
			streamNonce: nonce,
		});
	}, [shell, liveStore]);

	/** 重新拉取落库消息（回退/撤销后由宿主调用；仅当前线程） */
	const reload = useCallback(async (): Promise<void> => {
		const id = activeRef.current;
		if (id) {
			await loadMessages(id);
		}
	}, [loadMessages]);

	return useMemo(
		() => ({
			messages,
			liveStream,
			isStreaming,
			send,
			continueTurn,
			reload,
			stop,
		}),
		[messages, liveStream, isStreaming, send, continueTurn, reload, stop]
	);
}
