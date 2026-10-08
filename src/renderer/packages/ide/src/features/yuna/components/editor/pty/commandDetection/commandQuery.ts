/**
 * commandQuery：命令查询与快照组装的纯逻辑。
 * 与驱动解耦，便于单测：给定命令集合与行号，定位所属命令并组装快照。
 */

import type { IBuffer } from '@xterm/xterm';
import { isFullTerminalCommand, type ICurrentPartialCommand, type ITerminalCommand } from './terminalCommand';
import type { TerminalCommandSnapshot } from './types';

/** 读取缓冲区内指定行区间的文本（按软换行拼接，去除结尾空行） */
export function readOutputRange(buffer: IBuffer, startLine: number, endLine: number): string {
	if (startLine >= endLine) {
		return '';
	}
	let output = '';
	let currentLine = '';
	for (let i = startLine; i < endLine; i++) {
		const line = buffer.getLine(i);
		if (!line) {
			continue;
		}
		// info 软换行状态存储于「下一行」，据此决定本行是否与下行拼接
		const isWrapped = i + 1 < endLine ? !!buffer.getLine(i + 1)?.isWrapped : false;
		currentLine += line.translateToString(!isWrapped);
		if (!isWrapped) {
			output += `${currentLine}\n`;
			currentLine = '';
		}
	}
	if (currentLine.length > 0) {
		output += currentLine;
	}
	return output;
}

/**
 * 定位指定缓冲区行号所属的命令（提示符起始行为归属基准）：
 * 进行中命令优先（其提示符起始行之后都归它），否则倒序取提示符起始行不晚于该行的最近命令。
 */
export function resolveCommandForLine(
	commands: readonly ITerminalCommand[],
	current: ICurrentPartialCommand | undefined,
	line: number,
): ITerminalCommand | ICurrentPartialCommand | undefined {
	if (current?.promptStartMarker && line >= current.promptStartMarker.line) {
		return current;
	}
	if (commands.length === 0) {
		return undefined;
	}
	const firstLine = (commands[0].promptStartMarker ?? commands[0].marker)?.line;
	if (firstLine === undefined || firstLine > line) {
		return undefined;
	}
	for (let i = commands.length - 1; i >= 0; i--) {
		const markerLine = (commands[i].promptStartMarker ?? commands[i].marker)?.line;
		if (markerLine !== undefined && markerLine <= line) {
			return commands[i];
		}
	}
	return undefined;
}

/** 组装快照入参 */
export interface BuildSnapshotParams {
	/** 目标命令（完整或进行中） */
	command: ITerminalCommand | ICurrentPartialCommand;
	/** 活动缓冲区 */
	buffer: IBuffer;
	/** 进行中命令的输出结束行（当前光标绝对行） */
	currentCursorLine: number;
	/** 当前工作目录 */
	cwd: string;
}

/** 由命令对象组装快照；缺少必要标记时返回 undefined */
export function buildCommandSnapshot(params: BuildSnapshotParams): TerminalCommandSnapshot | undefined {
	const { command, buffer, currentCursorLine, cwd } = params;
	const full = isFullTerminalCommand(command);

	const startLine = full ? command.marker?.line : command.commandStartMarker?.line;
	const executedLine = full ? command.executedMarker?.line : command.commandExecutedMarker?.line;
	if (startLine === undefined || executedLine === undefined) {
		return undefined;
	}
	const endLine = full ? command.endMarker?.line ?? currentCursorLine : currentCursorLine;
	if (endLine < executedLine) {
		return undefined;
	}

	// info 命令行优先取完整命令文本；进行中命令回落到其已记录文本
	const commandText = command.command ?? '';
	return {
		command: commandText,
		output: readOutputRange(buffer, executedLine, endLine).replace(/\n+$/, ''),
		cwd,
		startLine,
		endLine,
	};
}
