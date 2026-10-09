/**
 * heuristicsTypes：命令检测能力与平台启发式策略之间的接口契约。
 * 能力本体负责命令/标记状态管理，平台差异（Windows/conpty 标记校正）
 * 由启发式策略实现，通过该契约读写状态并触发事件。
 */

import type { IMarker } from '@xterm/xterm';
import type { ITerminalCommand } from './terminalCommand';
import type { PartialTerminalCommand } from './partialTerminalCommand';

/** 命令起始选项（上游 IHandleCommandOptions） */
export interface IHandleCommandOptions {
	/** 复用已有标记而非注册新标记 */
	marker?: IMarker;
	/** 忽略命令行（FinalTerm 133 序列命令行不可信，仅记录位置） */
	ignoreCommandLine?: boolean;
}

/** 终端尺寸 */
export interface TerminalDimensions {
	cols: number;
	rows: number;
}

/** 启发式策略可访问的能力宿主接口 */
export interface CommandDetectionHost {
	/** 进行中的命令 */
	readonly currentCommand: PartialTerminalCommand;
	/** 已完成命令 */
	readonly commands: readonly ITerminalCommand[];
	/** 当前终端尺寸 */
	readonly dimensions: TerminalDimensions;
	/** 光标移动期间收集的标记（可整体替换/清空） */
	commandMarkers: IMarker[];
	/** 提示符终结符（用于动态提示符识别） */
	readonly promptTerminator: string | undefined;
	/** 是否禁用命令存储（Task 序列置位，clear/cls 清理逻辑跳过） */
	readonly isCommandStorageDisabled: boolean;
	/** 提示符输入模型推导出的命令行文本 */
	readonly promptInputValue: string;
	/** promptInput 中 ghost text 起始索引；-1 表示无 */
	readonly promptGhostTextIndex: number;
	/** 富命令检测已置位（OSC 633;P;HasRichCommandDetection=True；序列位置可信时停用 conpty 校正） */
	readonly isRichCommandDetection: boolean;
	/** 移除视口内的已完成命令 */
	clearCommandsInViewport(): void;
	/** 触发命令开始事件 */
	fireCommandStarted(marker: IMarker | undefined): void;
	/** 触发命令执行事件 */
	fireCommandExecuted(command: ITerminalCommand | PartialTerminalCommand): void;
	/** 触发进行中命令失效事件 */
	fireCurrentCommandInvalidated(): void;
}

/** 平台启发式策略 */
export interface PtyHeuristics {
	/** 命令开始（能力已判定需走平台路径时调用） */
	handleCommandStart(options?: IHandleCommandOptions): void;
	/** 命令执行 */
	handleCommandExecuted(): void;
	/** 命令完结前（补执行/校正标记） */
	preHandleCommandFinished?(): void;
	/** 命令完结后（按命令行文本重定位执行位置） */
	postHandleCommandFinished?(): void;
	/** 命令入库前（clear/cls 触发视口清理） */
	handleBeforeCommandFinished?(command: ITerminalCommand): void;
	/** 终端尺寸变化前 */
	preHandleResize?(e: { cols: number; rows: number }): void;
	/** 释放资源 */
	dispose(): void;
}
