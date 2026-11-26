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

/** 当前命令清单语义签名（id/label/enabled；run 闭包变化不触发订阅重渲染） */
let stateSignature = '';

/** 订阅监听器集合 */
const listeners = new Set<() => void>();

/** 计算命令清单语义签名：只比较影响 UI 的字段，避免函数闭包每次新建导致无限通知 */
function buildCommandSignature(commands: readonly ExplorerQuickCommand[]): string {
	return commands
		.map((item) => `${item.id}\u0000${item.label}\u0000${item.enabled ? '1' : '0'}`)
		.join('\u0001');
}

/**
 * 写入资源管理器快捷命令清单（整体替换，幂等覆盖）
 * @param commands 命令清单
 */
export function setExplorerQuickCommands(commands: readonly ExplorerQuickCommand[]): void {
	const nextSignature = buildCommandSignature(commands);
	// info 始终更新最新闭包；仅语义变化才通知，防止 effect 每轮重建命令导致 setState 循环
	state = commands;
	if (nextSignature === stateSignature) {
		return;
	}
	stateSignature = nextSignature;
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

/** 资源管理器命令标识清单（门控覆盖范围） */
export const EXPLORER_QUICK_COMMAND_IDS = [
	'explorer.newFile',
	'explorer.newFolder',
	'explorer.refresh',
	'explorer.collapseAll',
	'explorer.revealActiveFile',
	'explorer.copyActivePath',
	'explorer.copyActiveRelativePath',
	'explorer.compareWithSelected',
] as const;

/** 资源管理器命令标识 */
export type ExplorerQuickCommandId = (typeof EXPLORER_QUICK_COMMAND_IDS)[number];

/** 比较基线（资源管理器中选中的文件） */
export type ExplorerCompareBaseline = {
	/** 基线文件相对路径 */
	relPath: string;
	/** 基线文件所属根键 */
	rootKey: string;
};

/** 命令可用性判定入参（挂载层把实时状态归一后传入） */
export type ExplorerCommandGateInput = {
	/** 是否存在工作区（false 时整组命令隐藏） */
	hasWorkspace: boolean;
	/** 活动文件相对路径（空串/null 表示无活动文件） */
	activeFilePath: string | null;
	/** 活动文件所属根键（无活动 tab 时传主根键） */
	activeRootKey: string;
	/** 活动文件所属根的动作集是否就绪 */
	hasActionSet: boolean;
	/** 活动 tab 是否为虚拟内容（如 git 虚拟文档） */
	activeIsVirtual: boolean;
	/** 显示活动文件是否命中可定位目标 */
	canRevealActiveFile: boolean;
	/** 选中项作为比较基线（无选中传 null） */
	compareBaseline: ExplorerCompareBaseline | null;
};

/** 命令可用性判定结果 */
export type ExplorerCommandGate = {
	/** 整组命令是否可见（无工作区时隐藏） */
	visible: boolean;
	/** 各命令是否可执行 */
	enabled: Readonly<Record<ExplorerQuickCommandId, boolean>>;
};

/**
 * 判定资源管理器命令可用性（纯函数，不读写外部状态）。
 * @param input 归一后的实时状态
 * @returns 整组可见性与各命令可执行标记
 */
export function resolveExplorerCommandEnabled(input: ExplorerCommandGateInput): ExplorerCommandGate {
	// info 活动路径归一去空白与反斜杠；空串视为无活动文件
	const activeRel = input.activeFilePath?.trim().replace(/\\/g, '/') ?? '';
	const hasActiveFile = activeRel !== '';
	// info 复制类命令要求活动文件、动作集就绪且非虚拟内容
	const canCopy = hasActiveFile && input.hasActionSet && !input.activeIsVirtual;
	// info 比较命令要求基线与活动文件同根且不是同一文件
	const baseline = input.compareBaseline;
	const canCompare =
		hasActiveFile &&
		baseline != null &&
		baseline.rootKey === input.activeRootKey &&
		baseline.relPath !== activeRel;
	const workspace = input.hasWorkspace;
	return {
		visible: workspace,
		enabled: {
			'explorer.newFile': workspace,
			'explorer.newFolder': workspace,
			'explorer.refresh': workspace,
			'explorer.collapseAll': workspace,
			'explorer.revealActiveFile': workspace && hasActiveFile && input.canRevealActiveFile,
			'explorer.copyActivePath': workspace && canCopy,
			'explorer.copyActiveRelativePath': workspace && canCopy,
			'explorer.compareWithSelected': workspace && canCompare,
		},
	};
}
