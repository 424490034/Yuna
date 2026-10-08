/**
 * promptInputDerive：命令行推导的编排。
 * 组合「缓冲区命令行提取 + 尾部空白校正 + ghost text 扫描与修剪」三步纯计算，
 * 让提示符输入模型专注状态与事件。
 */

import type { IBuffer } from '@xterm/xterm';
import { scanForGhostText } from './ghostText';
import { adjustTrailingWhitespace, computeCommandLine } from './promptInputCompute';

/** 命令行推导入参 */
export interface DeriveCommandLineParams {
	/** 活动缓冲区 */
	buffer: IBuffer;
	/** 终端行数 */
	rows: number;
	/** 命令起始行标记的行号 */
	commandStartMarkerLine: number;
	/** 命令起始列 */
	commandStartX: number;
	/** 续行提示符 */
	continuationPrompt: string | undefined;
	/** shell 类型（仅区分 fish） */
	shellType: string | undefined;
	/** 上一次的命令行文本（尾部空白校正用） */
	previousValue: string;
	/** 上一次的光标索引 */
	previousCursorIndex: number;
	/** 最近一次用户输入 */
	lastUserInput: string;
}

/** 命令行推导结果 */
export interface DerivedCommandLine {
	/** 命令行文本 */
	value: string;
	/** 光标索引 */
	cursorIndex: number;
	/** ghost text 起始索引；-1 表示无 */
	ghostTextIndex: number;
}

/** 依据缓冲区推导命令行文本、光标索引与 ghost text；命令起始行不可读时返回 undefined */
export function deriveCommandLine(params: DeriveCommandLineParams): DerivedCommandLine | undefined {
	const computed = computeCommandLine({
		buffer: params.buffer,
		rows: params.rows,
		commandStartMarkerLine: params.commandStartMarkerLine,
		commandStartX: params.commandStartX,
		continuationPrompt: params.continuationPrompt,
		shellType: params.shellType,
	});
	if (!computed) {
		return undefined;
	}

	let value = adjustTrailingWhitespace({
		value: computed.value,
		cursorIndex: computed.cursorIndex,
		previousValue: params.previousValue,
		previousCursorIndex: params.previousCursorIndex,
		lastUserInput: params.lastUserInput,
		continuationPrompt: params.continuationPrompt,
	});

	let ghostTextIndex = scanForGhostText({
		buffer: params.buffer,
		line: computed.line,
		cursorIndex: computed.cursorIndex,
		commandStartX: params.commandStartX,
		commandStartLine: params.commandStartMarkerLine,
		value,
	});

	// info ghost text 末尾若含不可见空白，按已确认文本修剪
	if (ghostTextIndex > -1 && value.substring(ghostTextIndex).endsWith(' ')) {
		value = value.trim();
		if (!value.substring(ghostTextIndex)) {
			ghostTextIndex = -1;
		}
	}

	return { value, cursorIndex: computed.cursorIndex, ghostTextIndex };
}
