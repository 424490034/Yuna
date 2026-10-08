/**
 * commandDetectionInternals：命令检测能力的内部纯逻辑。
 * 与驱动解耦，便于复用与单测：视口清理、命令行可信度判定与平台识别。
 */

import type { Terminal } from '@xterm/xterm';
import { isFullTerminalCommand, type ITerminalCommand, type ICurrentPartialCommand } from './terminalCommand';
import type { PartialTerminalCommand } from './partialTerminalCommand';
import type { CommandLineConfidence } from './types';

/** 是否为 Windows 平台（决定启用 conpty 标记校正启发式） */
export function isWindowsPlatform(): boolean {
	try {
		const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
		return /windows/i.test(ua);
	} catch {
		return false;
	}
}

/** 移除视口内的已完成命令（视口起点之前的命令保留） */
export function removeCommandsInViewport(terminal: Terminal, commands: ITerminalCommand[]): void {
	const baseY = terminal.buffer.active.baseY;
	let count = 0;
	for (let i = commands.length - 1; i >= 0; i--) {
		const line = commands[i].marker?.line;
		if (line !== undefined && line < baseY) {
			break;
		}
		count += 1;
	}
	if (count > 0) {
		commands.splice(commands.length - count, count);
	}
}

/**
 * 判定命令行可信度：非 shell 显式上报（high）时，以缓冲区标记区间回填命令行文本；
 * 单行且起始列非行首时判定为 medium，否则 low。
 */
export function applyCommandConfidence(command: ITerminalCommand | PartialTerminalCommand): void {
	if (command.commandLineConfidence === 'high') {
		return;
	}
	const mutable = command as {
		command: string;
		commandLineConfidence: CommandLineConfidence;
	};
	mutable.command = command.extractCommandLine();
	mutable.commandLineConfidence = 'low';

	const full = isFullTerminalCommand(command);
	const promptStartMarker = command.promptStartMarker;
	const startMarker = full ? command.marker : (command as ICurrentPartialCommand).commandStartMarker;
	const executedMarker = full ? command.executedMarker : (command as ICurrentPartialCommand).commandExecutedMarker;
	const startX = full ? command.startX : (command as ICurrentPartialCommand).commandStartX;
	if (
		promptStartMarker &&
		startMarker &&
		executedMarker &&
		mutable.command.indexOf('\n') === -1 &&
		startX !== undefined &&
		startX > 0
	) {
		mutable.commandLineConfidence = 'medium';
	}
}
