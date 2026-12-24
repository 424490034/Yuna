import { useCallback, useSyncExternalStore } from 'react';
import {
	createEmptyLiveAgentBlocks,
	extractTodosFromLiveBlocks,
	type LiveAgentBlocksState,
} from '../utils/liveAgentBlocks';

/** 实时块派生的 Todo 项（与底部 TODO 面板数据结构一致） */
export type LiveAssistantTodoItem = {
	id: string;
	content: string;
	status: 'pending' | 'in_progress' | 'completed';
	activeForm?: string;
};

export type StreamingToolPreview = {
	name: string;
	partialJson: string;
	index: number;
} | null;

type StreamingSnapshot = {
	streaming: string;
	streamingThinking: string;
	streamingToolPreview: StreamingToolPreview;
	liveAssistantBlocks: LiveAgentBlocksState;
	thinkingTick: number;
};

const initialSnapshot: StreamingSnapshot = {
	streaming: '',
	streamingThinking: '',
	streamingToolPreview: null,
	liveAssistantBlocks: createEmptyLiveAgentBlocks(),
	thinkingTick: 0,
};

/** committed: 已发布的 snapshot，getSnapshot 返回此值 */
let committed: StreamingSnapshot = initialSnapshot;
/** pending: 累积中的 snapshot，setter 操作此值 */
let pending: StreamingSnapshot = committed;

const listeners = new Set<() => void>();
let emitRafId: number | null = null;
let lastPublishAt = 0;

/** 流式发布最小间隔：30fps，避免长 markdown 每帧重解析占满主线程拖慢输入 */
const MIN_PUBLISH_INTERVAL_MS = 1000 / 30;
/** 非激活档发布间隔：4fps，后台/失焦窗口的流式 UI 无需全速 */
const MIN_PUBLISH_INTERVAL_BG_MS = 1000 / 4;
/** 强制发布等待帧数：激活档超 2 帧、非激活档超 8 帧必发布（杜绝高频写入跳帧饥饿） */
const FORCE_PUBLISH_PENDING_FRAMES_ACTIVE = 2;
const FORCE_PUBLISH_PENDING_FRAMES_BG = 8;

/** 非激活门控（窗口隐藏/失焦时降低发布档位） */
let activeVisible = true;
/** pending 自上次发布以来等待的帧数（跳帧消除计数） */
let pendingFrames = 0;

/**
 * 更新激活可见门控：窗口隐藏/失焦降为 4fps，恢复立即发布滞留 pending。
 * 由 useStreamingChat 按 visibilitychange/blur/focus 驱动。
 */
export function setStreamingActiveVisible(visible: boolean): void {
	activeVisible = visible;
	if (visible) {
		publish(false);
	}
}

function subscribe(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/**
 * 公开订阅：每次 committed 快照发布（rAF flush）时收到回调。
 * 供门控型派生订阅使用：回调内自取快照比对，未命中时靠 Object.is 让 React bail out。
 */
export function subscribeStreaming(listener: () => void): () => void {
	return subscribe(listener);
}

function publish(force: boolean) {
	// info 未到发布间隔且等待未超帧数上限：保留 pending，下一帧再尝试（跳帧消除见 pendingFrames）
	const now = performance.now();
	const minInterval = activeVisible ? MIN_PUBLISH_INTERVAL_MS : MIN_PUBLISH_INTERVAL_BG_MS;
	const maxFrames = activeVisible ? FORCE_PUBLISH_PENDING_FRAMES_ACTIVE : FORCE_PUBLISH_PENDING_FRAMES_BG;
	if (
		!force &&
		!Object.is(committed, pending) &&
		now - lastPublishAt < minInterval &&
		pendingFrames + 1 < maxFrames
	) {
		pendingFrames += 1;
		scheduleFlush();
		return;
	}
	if (Object.is(committed, pending)) {
		return;
	}
	lastPublishAt = now;
	pendingFrames = 0;
	committed = pending;
	for (const listener of listeners) {
		listener();
	}
}

function scheduleFlush() {
	if (emitRafId !== null) {
		return;
	}
	// info 权衡：页签隐藏时 rAF 停摆，pending 会滞留到恢复可见后的下一帧才发布；
	// 隐藏期间本就无渲染、无需额外兜底，恢复可见后立即 flush，属可接受行为
	emitRafId = requestAnimationFrame(() => {
		emitRafId = null;
		publish(false);
	});
}

function writeField<K extends keyof StreamingSnapshot>(key: K, next: StreamingSnapshot[K]) {
	if (Object.is(pending[key], next)) {
		return;
	}
	pending = { ...pending, [key]: next };
	scheduleFlush();
}

type Updater<T> = T | ((prev: T) => T);

function resolve<T>(current: T, updater: Updater<T>): T {
	return typeof updater === 'function' ? (updater as (p: T) => T)(current) : updater;
}

export const streamingStore = {
	getStreaming: (): string => committed.streaming,
	getStreamingThinking: (): string => committed.streamingThinking,
	getStreamingToolPreview: (): StreamingToolPreview => committed.streamingToolPreview,
	getLiveAssistantBlocks: (): LiveAgentBlocksState => committed.liveAssistantBlocks,
	getThinkingTick: (): number => committed.thinkingTick,
	setStreaming(updater: Updater<string>) {
		writeField('streaming', resolve(pending.streaming, updater));
	},
	setStreamingThinking(updater: Updater<string>) {
		writeField('streamingThinking', resolve(pending.streamingThinking, updater));
	},
	setStreamingToolPreview(updater: Updater<StreamingToolPreview>) {
		writeField('streamingToolPreview', resolve(pending.streamingToolPreview, updater));
	},
	setLiveAssistantBlocks(updater: Updater<LiveAgentBlocksState>) {
		writeField('liveAssistantBlocks', resolve(pending.liveAssistantBlocks, updater));
	},
	resetLiveBlocks() {
		writeField('liveAssistantBlocks', createEmptyLiveAgentBlocks());
	},
	incrementThinkingTick() {
		writeField('thinkingTick', pending.thinkingTick + 1);
	},
	resetThinkingTick() {
		writeField('thinkingTick', 0);
	},
	/** 立即 flush 所有 pending 更新；用于流结束等需要同步清空的场景 */
	flush() {
		if (emitRafId !== null) {
			cancelAnimationFrame(emitRafId);
			emitRafId = null;
		}
		publish(true);
	},
};

export function useStreaming(): string {
	return useSyncExternalStore(subscribe, streamingStore.getStreaming, streamingStore.getStreaming);
}

export function useStreamingThinking(): string {
	return useSyncExternalStore(subscribe, streamingStore.getStreamingThinking, streamingStore.getStreamingThinking);
}

export function useStreamingToolPreview(): StreamingToolPreview {
	return useSyncExternalStore(subscribe, streamingStore.getStreamingToolPreview, streamingStore.getStreamingToolPreview);
}

export function useLiveAssistantBlocks(): LiveAgentBlocksState {
	return useSyncExternalStore(subscribe, streamingStore.getLiveAssistantBlocks, streamingStore.getLiveAssistantBlocks);
}

export function useThinkingTick(): number {
	return useSyncExternalStore(subscribe, streamingStore.getThinkingTick, streamingStore.getThinkingTick);
}

/** 判断快照是否已含可展示的 live 助手内容（正文/思考/工具预览/块） */
function hasLiveAssistantContent(snapshot: StreamingSnapshot): boolean {
	return (
		snapshot.streaming.length > 0 ||
		snapshot.streamingThinking.length > 0 ||
		snapshot.streamingToolPreview != null ||
		snapshot.liveAssistantBlocks.blocks.length > 0
	);
}

/**
 * 尾部 live 助手是否可见：等待态成立（即使尚无任何 token）或已收到任意 live 内容。
 * 返回布尔值，流式 delta 期间保持 true，父级不会因每个 chunk 重渲染。
 */
export function useLiveAssistantActive(fallbackAwaiting: boolean): boolean {
	const getSnapshot = useCallback(
		() => fallbackAwaiting || hasLiveAssistantContent(committed),
		[fallbackAwaiting]
	);
	return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** 实时块派生的 Todo 缓存：签名不变时复用同一数组引用 */
let liveTodosCache: LiveAssistantTodoItem[] = [];
let liveTodosSignature = '';

/** 计算实时块派生的 Todo（仅内容变化时更新缓存引用） */
function computeLiveTodos(): LiveAssistantTodoItem[] {
	const next = extractTodosFromLiveBlocks(committed.liveAssistantBlocks.blocks) ?? [];
	let signature = '';
	for (const todo of next) {
		signature += `${todo.id}\u0001${todo.status}\u0001${todo.content}\u0001${todo.activeForm ?? ''}\u0002`;
	}
	if (signature === liveTodosSignature) {
		return liveTodosCache;
	}
	liveTodosSignature = signature;
	liveTodosCache = next;
	return liveTodosCache;
}

/** 实时 TODO 订阅：仅当 TODO 内容变化时返回新数组引用，避免无关心跳重渲染 */
export function useLiveAssistantTodos(): LiveAssistantTodoItem[] {
	return useSyncExternalStore(subscribe, computeLiveTodos, computeLiveTodos);
}
