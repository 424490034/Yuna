/**
 * partialTerminalCommand：进行中的终端命令。
 * 记录命令起始 / 执行 / 结束标记与命令行文本，结束后可提升为完整命令。
 */

import type { IMarker, Terminal } from '@xterm/xterm';
import { extractCommandLine } from './commandBufferFormat';
import {
	TerminalCommand,
	type ICurrentPartialCommand,
} from './terminalCommand';
import type { CommandLineConfidence } from './types';

/** 依据现有标记行创建带偏移的克隆标记（偏移相对当前光标行） */
export function cloneMarker(terminal: Terminal, marker: IMarker, offset = 0): IMarker | undefined {
	return terminal.registerMarker(
		marker.line - (terminal.buffer.active.baseY + terminal.buffer.active.cursorY) + offset,
	);
}

/** 进行中的命令 */
export class PartialTerminalCommand implements ICurrentPartialCommand {
	promptStartMarker?: IMarker;

	commandStartMarker?: IMarker;

	commandStartX?: number;

	commandStartLineContent?: string;

	commandExecutedMarker?: IMarker;

	commandExecutedX?: number;

	commandFinishedMarker?: IMarker;

	command?: string;

	commandLineConfidence?: CommandLineConfidence;

	/** 命令行是否可信（nonce 校验通过；上游 isTrusted） */
	isTrusted?: boolean;

	cwd?: string;

	/** 续行段（F/G 序列登记；标记 + 结束列） */
	continuations?: { marker: IMarker; end: number }[];

	/** 当前未闭合续行标记（F 到 G 之间） */
	currentContinuationMarker?: IMarker;

	/** 右提示符起始列（H 序列） */
	commandRightPromptStartX?: number;

	/** 右提示符结束列（I 序列） */
	commandRightPromptEndX?: number;

	/** 命令结束前被判定失效（不再入完整命令列表） */
	isInvalid?: boolean;

	/** 近期是否发生过清屏（标记校正用） */
	wasCleared?: boolean;

	/** 命令执行时间戳 */
	private commandExecutedTimestamp?: number;

	/** 命令耗时 */
	private commandDuration?: number;

	constructor(private readonly xterm: Terminal) {}

	/** 记录执行时刻（仅首次） */
	markExecutedTime(): void {
		if (this.commandExecutedTimestamp === undefined) {
			this.commandExecutedTimestamp = Date.now();
		}
	}

	/** 记录结束时刻并结算耗时 */
	markFinishedTime(): void {
		if (this.commandDuration === undefined && this.commandExecutedTimestamp !== undefined) {
			this.commandDuration = Date.now() - this.commandExecutedTimestamp;
		}
	}

	/** 从缓冲区提取命令行 */
	extractCommandLine(): string {
		return extractCommandLine(
			this.xterm.buffer.active,
			this.xterm.cols,
			this.commandStartMarker,
			this.commandStartX,
			this.commandExecutedMarker,
			this.commandExecutedX,
		);
	}

	/**
	 * 提升为完整命令。
	 * 命令以反斜杠开头表示 shell 未真正执行（如换行续行），此时不提升；
	 * 命令起始标记缺失时返回 undefined。
	 */
	promoteToFullCommand(
		cwd: string | undefined,
		exitCode: number | undefined,
		ignoreCommandLine: boolean,
	): TerminalCommand | undefined {
		// info 命令完结但未触发执行事件时，用空命令行占位
		if (exitCode === undefined && this.command === undefined) {
			this.command = '';
		}
		if ((this.command !== undefined && !this.command.startsWith('\\')) || ignoreCommandLine) {
			if (this.commandStartMarker === undefined) {
				return undefined;
			}
			return new TerminalCommand(this.xterm, {
				command: ignoreCommandLine ? '' : this.command ?? '',
				commandLineConfidence: ignoreCommandLine ? 'low' : this.commandLineConfidence ?? 'low',
				timestamp: Date.now(),
				duration: this.commandDuration ?? 0,
				cwd,
				exitCode,
				marker: this.commandStartMarker,
				executedMarker: this.commandExecutedMarker,
				endMarker: this.commandFinishedMarker,
				promptStartMarker: this.promptStartMarker,
				startX: this.commandStartX,
				executedX: this.commandExecutedX,
				commandStartLineContent: this.commandStartLineContent,
			});
		}
		return undefined;
	}
}
