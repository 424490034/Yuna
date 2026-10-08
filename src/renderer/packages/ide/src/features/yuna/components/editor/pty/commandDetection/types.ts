/**
 * types：终端命令检测模块的共享类型。
 * 统一命令与生命周期语义，命名保持可辨识，便于各算法模块对接。
 */

import type { IMarker } from '@xterm/xterm';
import type { Event } from './localEmitter';

/**
 * 命令行可信度：
 * - high：由 shell 显式上报（本项目无 shell integration，一般不会出现）
 * - medium：单行且起始列非行首，推测可信
 * - low：缓冲区推测
 */
export type CommandLineConfidence = 'low' | 'medium' | 'high';

/** 命令标记事件载荷：仅需命令起始行标记（标记随行滚动/回收自动回收） */
export interface CommandMarkerEvent {
	marker?: IMarker;
}

/**
 * 命令生命周期事件集。
 * 命令起始 / 执行 / 结束事件由本地驱动基于回车与提示符识别合成。
 */
export interface CommandLifecycle {
	/** 新命令输入开始（提示符出现后） */
	readonly onCommandStart: Event<CommandMarkerEvent>;
	/** 命令起始列变化（同一条命令内） */
	readonly onCommandStartChanged: Event<void>;
	/** 命令执行（回车、输出开始前） */
	readonly onCommandExecuted: Event<CommandMarkerEvent>;
	/** 命令结束（下一条提示符出现） */
	readonly onCommandFinished: Event<CommandMarkerEvent>;
}

/** 结构化行范围（供终端选区定位使用；1-based 闭区间） */
export interface CommandLineRange {
	startLine: number;
	endLine: number;
}

/** 终端命令快照（供「添加到对话」取用） */
export interface TerminalCommandSnapshot {
	/** 命令行文本（可能为空：未捕获到） */
	command: string;
	/** 命令输出文本（去除结尾空行） */
	output: string;
	/** 当前工作目录（可能为空） */
	cwd: string;
	/** 命令起始行（缓冲区绝对行号，0-based） */
	startLine: number;
	/** 输出结束行（缓冲区绝对行号，0-based） */
	endLine: number;
}
