/**
 * windowsCommandRescan：按命令行文本重定位命令的执行位置。
 * conpty 下命令执行标记可能漂移，从命令起始行向下逐字符匹配命令行，
 * 命中处即认为命令执行结束，据此重建执行标记。
 */

import type { Terminal } from '@xterm/xterm';
import type { ICurrentPartialCommand } from './terminalCommand';

/**
 * 从命令起始行向下扫描，逐字符匹配命令行文本以重定位执行标记。
 * 命令行文本或起始/执行行缺失时不做处理。
 */
export function rescanExecutedMarker(terminal: Terminal, current: ICurrentPartialCommand): void {
	const commandText = current.command;
	const commandLine = current.commandStartMarker?.line;
	const executedLine = current.commandExecutedMarker?.line;
	if (
		!commandText ||
		commandText.length === 0 ||
		commandLine === undefined ||
		commandLine === -1 ||
		executedLine === undefined ||
		executedLine === -1
	) {
		return;
	}

	// info 逐字符匹配命令行，命中即认为命令在该位置执行结束
	let matched = 0;
	let found = false;
	for (let i = commandLine; i <= executedLine && !found; i++) {
		const line = terminal.buffer.active.getLine(i);
		if (!line) {
			break;
		}
		const text = line.translateToString(true);
		for (let j = 0; j < text.length; j++) {
			// info 跳过后端未渲染或被裁剪掉的行尾空格
			while (commandText.length < matched && commandText[matched] === ' ') {
				matched++;
			}
			if (text[j] === commandText[matched]) {
				matched++;
			}
			if (matched === commandText.length) {
				const wrapsToNextLine = j >= terminal.cols - 1;
				current.commandExecutedMarker = terminal.registerMarker(
					i - (terminal.buffer.active.baseY + terminal.buffer.active.cursorY) + (wrapsToNextLine ? 1 : 0),
				);
				current.commandExecutedX = wrapsToNextLine ? 0 : j + 1;
				found = true;
				break;
			}
		}
	}
}

/** 触发 xterm 缓冲区的行删除事件（内部 API，缺失时安全跳过） */
export function fireBufferLineDelete(terminal: Terminal, index: number, amount: number): void {
	try {
		const core = (
			terminal as unknown as {
				_core?: {
					_bufferService?: {
						buffer?: {
							lines?: { onDeleteEmitter?: { fire(data: { index: number; amount: number }): void } };
						};
					};
				};
			}
		)._core;
		core?._bufferService?.buffer?.lines?.onDeleteEmitter?.fire({ index, amount });
	} catch {
		/* 内部结构不可用时跳过标记迁移 */
	}
}
