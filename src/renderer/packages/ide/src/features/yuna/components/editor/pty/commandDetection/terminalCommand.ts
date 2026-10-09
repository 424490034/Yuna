/**
 * terminalCommand：终端命令对象与命令接口。
 * 用标记（marker）记录命令起始 / 执行 / 结束位置，据此从缓冲区提取命令行与输出。
 * 说明：面向输出内容匹配的辅助函数未纳入本模块。
 */

import type { IMarker, Terminal } from '@xterm/xterm';
import { extractCommandLine, extractOutput } from './commandBufferFormat';
import type { CommandLineConfidence } from './types';

/** 命令对象属性 */
export interface ITerminalCommandProperties {
	/** 命令行文本 */
	command: string;
	/** 命令行可信度 */
	commandLineConfidence: CommandLineConfidence;
	/** 时间戳 */
	timestamp: number;
	/** 执行耗时（毫秒） */
	duration: number;
	/** 当前工作目录 */
	cwd: string | undefined;
	/** 退出码（本项目暂无来源，通常为 undefined） */
	exitCode: number | undefined;
	/** 命令起始行标记 */
	marker: IMarker | undefined;
	/** 命令执行行标记（回车后光标处） */
	executedMarker: IMarker | undefined;
	/** 命令结束行标记（下一条提示符处） */
	endMarker: IMarker | undefined;
	/** 提示符起始行标记 */
	promptStartMarker: IMarker | undefined;
	/** 命令起始列 */
	startX: number | undefined;
	/** 命令执行列 */
	executedX: number | undefined;
	/** 命令起始行文本（conpty 重印校正比对用） */
	commandStartLineContent: string | undefined;
}

/** 完整命令 */
export interface ITerminalCommand {
	readonly command: string;
	readonly commandLineConfidence: CommandLineConfidence;
	readonly cwd: string | undefined;
	/** 退出码（OSC 633;D 上报；启发式路径为 undefined） */
	readonly exitCode: number | undefined;
	readonly marker: IMarker | undefined;
	readonly executedMarker: IMarker | undefined;
	readonly promptStartMarker: IMarker | undefined;
	readonly commandStartLineContent: string | undefined;
	readonly startX: number | undefined;
	readonly executedX: number | undefined;
	endMarker: IMarker | undefined;
	readonly timestamp: number;
	readonly duration: number;
	extractCommandLine(): string;
	hasOutput(): boolean;
	getOutput(): string | undefined;
}

/** 完整终端命令 */
export class TerminalCommand implements ITerminalCommand {
	constructor(
		private readonly xterm: Terminal,
		private readonly props: ITerminalCommandProperties,
	) {}

	get command(): string {
		return this.props.command;
	}

	get commandLineConfidence(): CommandLineConfidence {
		return this.props.commandLineConfidence;
	}

	get cwd(): string | undefined {
		return this.props.cwd;
	}

	/** 退出码 */
	get exitCode(): number | undefined {
		return this.props.exitCode;
	}

	get marker(): IMarker | undefined {
		return this.props.marker;
	}

	get executedMarker(): IMarker | undefined {
		return this.props.executedMarker;
	}

	/** 结束标记可在校正流程中被替换（conpty 重印） */
	get endMarker(): IMarker | undefined {
		return this.props.endMarker;
	}

	set endMarker(value: IMarker | undefined) {
		this.props.endMarker = value;
	}

	get promptStartMarker(): IMarker | undefined {
		return this.props.promptStartMarker;
	}

	get commandStartLineContent(): string | undefined {
		return this.props.commandStartLineContent;
	}

	get startX(): number | undefined {
		return this.props.startX;
	}

	get executedX(): number | undefined {
		return this.props.executedX;
	}

	get timestamp(): number {
		return this.props.timestamp;
	}

	get duration(): number {
		return this.props.duration;
	}

	/** 是否已产生输出（执行标记早于结束标记） */
	hasOutput(): boolean {
		return (
			!this.props.executedMarker?.isDisposed &&
			!this.props.endMarker?.isDisposed &&
			!!(
				this.props.executedMarker &&
				this.props.endMarker &&
				this.props.executedMarker.line < this.props.endMarker.line
			)
		);
	}

	/** 从缓冲区提取命令行 */
	extractCommandLine(): string {
		return extractCommandLine(
			this.xterm.buffer.active,
			this.xterm.cols,
			this.props.marker,
			this.props.startX,
			this.props.executedMarker,
			this.props.executedX,
		);
	}

	/** 提取命令输出 */
	getOutput(): string | undefined {
		return extractOutput(this.xterm.buffer.active, this.props.executedMarker, this.props.endMarker);
	}
}

/** 进行中的命令属性 */
export interface ICurrentPartialCommand {
	/** 提示符起始行标记（命令归属判定基准） */
	promptStartMarker?: IMarker;
	/** 命令起始行标记 */
	commandStartMarker?: IMarker;
	/** 命令起始列 */
	commandStartX?: number;
	/** 命令起始行文本 */
	commandStartLineContent?: string;
	/** 命令执行行标记 */
	commandExecutedMarker?: IMarker;
	/** 命令执行列 */
	commandExecutedX?: number;
	/** 命令结束行标记 */
	commandFinishedMarker?: IMarker;
	/** 命令行文本 */
	command?: string;
	/** 命令行可信度 */
	commandLineConfidence?: CommandLineConfidence;
	/** 当前工作目录 */
	cwd?: string;
	/** 命令结束前被判定失效（不再入完整命令列表） */
	isInvalid?: boolean;
	/** 近期是否发生过清屏（标记校正用） */
	wasCleared?: boolean;
}

/** 完整命令判定 */
export function isFullTerminalCommand(command: ITerminalCommand | ICurrentPartialCommand): command is ITerminalCommand {
	return typeof (command as ITerminalCommand).hasOutput === 'function';
}
