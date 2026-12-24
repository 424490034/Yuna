// info 侧边对话独立流式槽：实例级外部存储（与全局 streamingStore 完全隔离，支持 useSyncExternalStore）
// info 写入经 requestAnimationFrame 合帧发布：多会话并行流式时每帧最多通知一次，避免逐 token 同步重渲染
import { useRef } from 'react';

import {
	createEmptyLiveAgentBlocks,
	type LiveAgentBlocksState,
} from '../../../../../../agent-chat/src/utils/liveAgentBlocks';

/** side store 状态（切片形状与主对话流式渲染消费一致） */
export interface SideLiveState {
	/** 流式正文 */
	text: string;
	/** 思考正文 */
	thinking: string;
	/** 工具预览 */
	toolPreview: { name: string; partialJson: string; index: number } | null;
	/** live 块（结构化正文，主对话相同渲染） */
	blocks: LiveAgentBlocksState;
}

/** 更新入参：值或与 setState 同形 updater */
type Updater<T> = T | ((prev: T) => T);

/** 应用 updater */
function apply<T>(prev: T, next: Updater<T>): T {
	return typeof next === 'function' ? (next as (p: T) => T)(prev) : next;
}

/** 空 live 状态 */
export function emptySideLiveState(): SideLiveState {
	return { text: '', thinking: '', toolPreview: null, blocks: createEmptyLiveAgentBlocks() };
}

/** 申请一帧调度（无 rAF 环境回退 setTimeout，返回值统一为数字句柄） */
function scheduleFrame(callback: () => void): number {
	if (typeof requestAnimationFrame === 'function') {
		return requestAnimationFrame(callback);
	}
	return setTimeout(callback, 16) as unknown as number;
}

/** 取消一帧调度（与 scheduleFrame 使用同一回退分支） */
function cancelFrame(handle: number): void {
	if (typeof cancelAnimationFrame === 'function') {
		cancelAnimationFrame(handle);
		return;
	}
	clearTimeout(handle as unknown as ReturnType<typeof setTimeout>);
}

/** side store（单个 hook 实例一个；实例内只有当前活跃 Tab 的流可见） */
export interface SideLiveStoreApi {
	/** 读快照 */
	getSnapshot: () => SideLiveState;
	/** 订阅 */
	subscribe: (cb: () => void) => () => void;
	/** 更新切片（挂起至下一帧统一发布） */
	update: <K extends keyof SideLiveState>(key: K, next: Updater<SideLiveState[K]>) => void;
	/** 清空（立即发布） */
	reset: () => void;
	/** 立即发布挂起更新（切回可见 / 收尾场景用；绕过低档间隔） */
	flushNow: () => void;
	/** 运行时切换低档发布间隔（激活/非激活切换用；undefined = 每帧发布） */
	setFlushIntervalMs: (ms?: number) => void;
}

/** 创建选项：flushIntervalMs 传入时启用低档发布间隔（非激活 Tab 降频用，可经 setFlushIntervalMs 运行时切换） */
export interface SideLiveStoreOptions {
	/** 最小发布间隔毫秒；undefined = 每帧发布（激活档现状） */
	flushIntervalMs?: number;
}

/** 创建 side store */
export function createSideLiveStore(opts?: SideLiveStoreOptions): SideLiveStoreApi {
	/** 已发布快照（getSnapshot 只有此处变化，保证引用稳定） */
	let committed: SideLiveState = emptySideLiveState();
	/** 累积中的快照（setter 操作此值） */
	let pending: SideLiveState = committed;
	/** 待触发的帧句柄（null 表示无挂起） */
	let frameHandle: number | null = null;
	/** 低档最小发布间隔（undefined = 每帧发布；运行时可经 setFlushIntervalMs 切换） */
	let minIntervalMs = opts?.flushIntervalMs;
	/** 上次发布时间戳（仅低档使用） */
	let lastPublishAt = 0;
	/** 低档间隔未到时的回退重排句柄 */
	let throttleHandle: ReturnType<typeof setTimeout> | null = null;
	/** 订阅者集合 */
	const listeners = new Set<() => void>();

	/** 提交 pending 并通知订阅者（绕过间隔门控，publish 与 flushNow 共用尾部） */
	const commit = (): void => {
		lastPublishAt = Date.now();
		if (Object.is(committed, pending)) {
			return;
		}
		committed = pending;
		for (const cb of listeners) {
			cb();
		}
	};

	/** 发布 pending（低档间隔门控：未到间隔回退定时器补发布，页签隐藏 rAF 停摆时仍能按间隔推进） */
	const publish = (): void => {
		frameHandle = null;
		if (minIntervalMs !== undefined) {
			const wait = lastPublishAt + minIntervalMs - Date.now();
			if (wait > 0) {
				if (throttleHandle !== null) {
					clearTimeout(throttleHandle);
				}
				throttleHandle = setTimeout(() => {
					throttleHandle = null;
					publish();
				}, wait);
				return;
			}
		}
		commit();
	};

	/** 安排一次合帧发布；无订阅者时直接推进快照，避免空转 rAF */
	const schedulePublish = (): void => {
		if (listeners.size === 0) {
			committed = pending;
			return;
		}
		if (frameHandle !== null) {
			return;
		}
		frameHandle = scheduleFrame(publish);
	};

	/** 读快照（useSyncExternalStore 用） */
	const getSnapshot = (): SideLiveState => committed;

	/** 订阅 */
	const subscribe = (cb: () => void): (() => void) => {
		listeners.add(cb);
		return () => {
			listeners.delete(cb);
		};
	};

	/** 按 setState 语义更新某个切片 */
	const update = <K extends keyof SideLiveState>(key: K, next: Updater<SideLiveState[K]>): void => {
		const resolved = apply(pending[key], next);
		if (Object.is(resolved, pending[key])) {
			return;
		}
		pending = { ...pending, [key]: resolved };
		schedulePublish();
	};

	/** 立即发布挂起更新（取消剩余帧/回退定时器调度，绕过低档间隔） */
	const flushNow = (): void => {
		if (frameHandle !== null) {
			cancelFrame(frameHandle);
			frameHandle = null;
		}
		if (throttleHandle !== null) {
			clearTimeout(throttleHandle);
			throttleHandle = null;
		}
		commit();
	};

	/** 清空（流结束/重置用，立即发布） */
	const reset = (): void => {
		if (frameHandle !== null) {
			cancelFrame(frameHandle);
			frameHandle = null;
		}
		if (throttleHandle !== null) {
			clearTimeout(throttleHandle);
			throttleHandle = null;
		}
		const empty = emptySideLiveState();
		pending = empty;
		committed = empty;
		for (const cb of listeners) {
			cb();
		}
	};

	/** 运行时切换低档发布间隔（undefined = 每帧发布） */
	const setFlushIntervalMs = (ms?: number): void => {
		minIntervalMs = ms;
	};

	return { getSnapshot, subscribe, update, reset, flushNow, setFlushIntervalMs };
}

/** hook 内创建并持有 side store（useRef 防重渲染重建；档位由 useSideConversationChat 经 setFlushIntervalMs 同步） */
export function useSideLiveStore(opts?: SideLiveStoreOptions): SideLiveStoreApi {
	/** store ref */
	const ref = useRef<SideLiveStoreApi | null>(null);
	if (!ref.current) {
		ref.current = createSideLiveStore(opts);
	}
	return ref.current;
}
