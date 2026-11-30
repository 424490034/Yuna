// info 侧边对话独立流式槽：实例级外部存储（与全局 streamingStore 完全隔离，支持 useSyncExternalStore）
import { useRef } from 'react';

import {
	createEmptyLiveAgentBlocks,
	type LiveAgentBlocksState,
} from '../../utils/liveAgentBlocks';

/** side store 状态（切片形状与主对话流式渲染消费一致） */
export interface SideLiveState {
	/** 流式正文 */
	text: string;
	/** 思考正文 */
	thinking: string;
	/** 工具预览 */
	toolPreview: { name: string; partialJson: string; index: number } | null;
	/** live 块（结构化正文，主对话同款渲染） */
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

/** side store（单个 hook 实例一个；实例内只有当前活跃 Tab 的流可见） */
export interface SideLiveStoreApi {
	/** 读快照 */
	getSnapshot: () => SideLiveState;
	/** 订阅 */
	subscribe: (cb: () => void) => () => void;
	/** 更新切片 */
	update: <K extends keyof SideLiveState>(key: K, next: Updater<SideLiveState[K]>) => void;
	/** 清空 */
	reset: () => void;
}

/** 创建 side store */
export function createSideLiveStore(): SideLiveStoreApi {
	/** 状态（更新即替换引用，React 订阅经 notify 拉取） */
	let state: SideLiveState = emptySideLiveState();
	/** 订阅者集合 */
	const listeners = new Set<() => void>();

	/** 通知订阅者 */
	const notify = (): void => {
		for (const cb of listeners) {
			cb();
		}
	};

	/** 读快照（useSyncExternalStore 用） */
	const getSnapshot = (): SideLiveState => state;

	/** 订阅 */
	const subscribe = (cb: () => void): (() => void) => {
		listeners.add(cb);
		return () => {
			listeners.delete(cb);
		};
	};

	/** 按 setState 语义更新某个切片 */
	const update = <K extends keyof SideLiveState>(key: K, next: Updater<SideLiveState[K]>): void => {
		const resolved = apply(state[key], next);
		if (resolved === state[key]) {
			return;
		}
		state = { ...state, [key]: resolved };
		notify();
	};

	/** 清空（流结束/重置用） */
	const reset = (): void => {
		state = emptySideLiveState();
		notify();
	};

	return { getSnapshot, subscribe, update, reset };
}

/** hook 内创建并持有 side store（useRef 防重渲染重建） */
export function useSideLiveStore(): SideLiveStoreApi {
	/** store ref */
	const ref = useRef<SideLiveStoreApi | null>(null);
	if (!ref.current) {
		ref.current = createSideLiveStore();
	}
	return ref.current;
}
