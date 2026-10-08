/**
 * localCommandDriver：命令检测的本地驱动（替代 shell integration）。
 * 无 OSC 633 数据源时，以「提示符识别 = 命令开始」+「回车 = 命令执行」+
 * 「下一条提示符 = 上一条结束」合成命令生命周期，并处理清屏与光标重印失效。
 */

import type { Terminal } from '@xterm/xterm';
import { detectPrompt } from './promptDetection';
import type { CommandDetectionCapability } from './commandDetectionCapability';

/** 认定输入为命令的最小光标列（小于该值视为空回车） */
const MINIMUM_PROMPT_LENGTH = 2;

/** 光标静止判定清屏/重印的防抖时长 */
const CURSOR_MOVE_DEBOUNCE_MS = 500;

/** 本地驱动：把终端事件翻译为能力本体的命令生命周期调用 */
export interface LocalCommandDriver {
	/** 用户输入（识别回车） */
	handleData(data: string): void;
	/** 缓冲区写入解析完成（尝试识别提示符） */
	handleWriteParsed(): void;
	/** 光标移动（防抖后判定重印；并尝试识别提示符） */
	handleCursorMove(): void;
	/** 终端尺寸变化 */
	handleResize(e: { cols: number; rows: number }): void;
	/** 清屏序列 */
	handleEraseInDisplay(params: (number | number[])[]): void;
	/** 释放资源 */
	dispose(): void;
}

/** 创建本地驱动 */
export function createLocalCommandDriver(
	terminal: Terminal,
	capability: CommandDetectionCapability,
): LocalCommandDriver {
	/** 最近识别到提示符的绝对行（去重） */
	let lastPromptAbsLine = -1;
	/** 光标移动防抖计时器 */
	let cursorMoveTimer: ReturnType<typeof setTimeout> | undefined;

	/** 检测光标行是否为提示符；是则完结上一条并开启新命令 */
	const detectPromptIfNeeded = (): void => {
		// info 输入态说明已在当前命令内，避免把输出行误判为新提示符
		if (capability.isInputState()) {
			return;
		}
		const line = capability.absCursorLine();
		if (line === lastPromptAbsLine) {
			return;
		}
		const text = terminal.buffer.active.getLine(line)?.translateToString(true) ?? '';
		const match = detectPrompt(text, undefined);
		if (!match) {
			return;
		}
		lastPromptAbsLine = line;
		capability.notePromptText(match.prompt);
		capability.beginCommand();
	};

	return {
		handleData(data: string): void {
			// info 光标越过最小列才视为命令执行，过滤空回车
			if (data === '\r' && terminal.buffer.active.cursorX >= MINIMUM_PROMPT_LENGTH) {
				capability.executeCommand();
			}
		},
		handleWriteParsed(): void {
			detectPromptIfNeeded();
		},
		handleCursorMove(): void {
			if (cursorMoveTimer !== undefined) {
				clearTimeout(cursorMoveTimer);
			}
			cursorMoveTimer = setTimeout(() => {
				cursorMoveTimer = undefined;
				// info 备用缓冲区（全屏程序）不参与重印判定
				if (terminal.buffer.active !== terminal.buffer.normal) {
					return;
				}
				// info 光标跑到当前命令起始行之前，视为 watch/tsc 类重印，失效视口内命令
				const startLine = capability.currentStartLine();
				if (startLine !== undefined && capability.absCursorLine() < startLine) {
					capability.invalidateCurrentCommand();
				}
			}, CURSOR_MOVE_DEBOUNCE_MS);
			detectPromptIfNeeded();
		},
		handleResize(e: { cols: number; rows: number }): void {
			capability.resize(e);
		},
		handleEraseInDisplay(params: (number | number[])[]): void {
			capability.eraseInDisplay(params);
		},
		dispose(): void {
			if (cursorMoveTimer !== undefined) {
				clearTimeout(cursorMoveTimer);
				cursorMoveTimer = undefined;
			}
		},
	};
}
