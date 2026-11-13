/**
 * explorerQuickCommands — 命令面板中的资源管理器命令注册表（模块级外部 store）。
 * 挂载层在渲染期外写入最新命令清单，命令面板经 useSyncExternalStore 订阅；
 * 无工作区时注册空清单即天然隐藏，条目自身可带 enabled 表达临时禁用。
 */

import { useSyncExternalStore } from 'react';

/** 命令面板资源管理器命令条目（label 已由注册方翻译） */
export type ExplorerQuickCommand = {
	/** 命令标识（过滤与去重） */
	id: string;
	/** 展示文案 */
	label: string;
	/** 是否可执行（false 时置灰并跳过执行） */
	enabled: boolean;
	/** 执行动作 */
	run: () => void;
};

/** 当前命令清单（空数组表示无工作区/未注册） */
let state: readonly ExplorerQuickCommand[] = [];

/** 订阅者集合 */
const listeners = new Set<() => void>();

/**
 * 写入资源管理器命令清单（引用替换触发订阅者重渲）。
 * @param commands 最新命令清单
 */
export function setExplorerQuickCommands(commands: readonly ExplorerQuickCommand[]): void {
	state = commands;
	for (const listener of listeners) {
		listener();
	}
}

/**
 * 外部 store 订阅（useSyncExternalStore 协议）。
 * @param listener 订阅回调
 */
function subscribe(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/** 读取资源管理器命令清单（命令面板过滤与渲染数据源） */
export function useExplorerQuickCommands(): readonly ExplorerQuickCommand[] {
	return useSyncExternalStore(subscribe, () => state);
}
