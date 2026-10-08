/**
 * promptInputCompute：命令行提取的纯计算逻辑。
 * 从 PromptInputModel 的缓冲区分析部分抽出，保持模型类精简：
 * 依据命令起始标记与光标位置，从终端缓冲区推导命令行文本、光标索引与所在行。
 */

import type { IBuffer, IBufferLine } from '@xterm/xterm';

/** 命令行提取入参 */
export interface ComputeCommandLineParams {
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
}

/** 命令行提取结果 */
export interface ComputeCommandLineResult {
	/** 推导出的命令行文本 */
	value: string;
	/** 光标索引 */
	cursorIndex: number;
	/** ghost text 扫描所用的起始行 */
	line: IBufferLine;
}

/** 该行是否以续行提示符开头 */
function lineContainsContinuationPrompt(lineText: string, continuationPrompt: string | undefined): boolean {
	return !!(continuationPrompt && lineText.startsWith(continuationPrompt.trimEnd()));
}

/** 修剪行首续行提示符 */
function trimContinuationPrompt(lineText: string, continuationPrompt: string | undefined): string {
	if (lineContainsContinuationPrompt(lineText, continuationPrompt)) {
		return lineText.substring(continuationPrompt?.length ?? 0);
	}
	return lineText;
}

/** 计算续行提示符的单元格宽度 */
function getContinuationPromptCellWidth(
	line: IBufferLine,
	lineText: string,
	continuationPrompt: string | undefined,
): number {
	if (!continuationPrompt || !lineText.startsWith(continuationPrompt.trimEnd())) {
		return 0;
	}
	let buffer = '';
	let x = 0;
	let cell = line.getCell(x);
	while (buffer !== continuationPrompt && cell) {
		buffer += cell.getChars();
		x += 1;
		cell = line.getCell(x);
	}
	return x;
}

/** 起始列到光标列的字符数 */
function getRelativeCursorIndex(startCellX: number, buffer: IBuffer, line: IBufferLine): number {
	return line?.translateToString(false, startCellX, buffer.cursorX).length ?? 0;
}

/** 依据缓冲区推导命令行文本与光标索引；命令起始行缺失或不可读时返回 undefined */
export function computeCommandLine(
	params: ComputeCommandLineParams,
): ComputeCommandLineResult | undefined {
	const { buffer, rows, commandStartX, continuationPrompt, shellType } = params;
	let commandStartY = params.commandStartMarkerLine;
	let line = buffer.getLine(commandStartY);
	const absoluteCursorY = buffer.baseY + buffer.cursorY;
	let cursorIndex: number | undefined;

	let commandLine = line?.translateToString(true, commandStartX);
	if (shellType === 'fish' && (!line || !commandLine)) {
		commandStartY += 1;
		line = buffer.getLine(commandStartY);
		if (line) {
			commandLine = line.translateToString(true);
			cursorIndex = absoluteCursorY === commandStartY ? buffer.cursorX : commandLine?.trimEnd().length;
		}
	}
	if (line === undefined || commandLine === undefined) {
		return undefined;
	}

	let value = commandLine;
	if (cursorIndex === undefined) {
		if (absoluteCursorY === commandStartY) {
			cursorIndex = Math.min(getRelativeCursorIndex(commandStartX, buffer, line), commandLine.length);
		} else {
			cursorIndex = commandLine.trimEnd().length;
		}
	}

	// info 命令起始行到光标行之间的多行拼接（软换行 / 续行提示符）
	for (let y = commandStartY + 1; y <= absoluteCursorY; y++) {
		const nextLine = buffer.getLine(y);
		const lineText = nextLine?.translateToString(true);
		if (!lineText || !nextLine) {
			continue;
		}
		if (
			nextLine.isWrapped ||
			(absoluteCursorY === y && continuationPrompt && !lineContainsContinuationPrompt(lineText, continuationPrompt))
		) {
			value += lineText;
			const relativeCursorIndex = getRelativeCursorIndex(0, buffer, nextLine);
			cursorIndex += absoluteCursorY === y ? relativeCursorIndex : lineText.length;
		} else if (shellType === 'fish') {
			if (value.endsWith('\\')) {
				value = value.substring(0, value.length - 1);
				value += lineText.trim();
				cursorIndex += lineText.trim().length - 1;
			} else if (/^ {6,}/.test(lineText)) {
				value += `\n${lineText.trim()}`;
				cursorIndex += lineText.trim().length + 1;
			} else {
				value += lineText;
				cursorIndex += lineText.length;
			}
		} else if (continuationPrompt === undefined || lineContainsContinuationPrompt(lineText, continuationPrompt)) {
			const trimmedLineText = trimContinuationPrompt(lineText, continuationPrompt);
			value += `\n${trimmedLineText}`;
			if (absoluteCursorY === y) {
				const continuationCellWidth = getContinuationPromptCellWidth(nextLine, lineText, continuationPrompt);
				const relativeCursorIndex = getRelativeCursorIndex(continuationCellWidth, buffer, nextLine);
				cursorIndex += relativeCursorIndex + 1;
			} else {
				cursorIndex += trimmedLineText.length + 1;
			}
		}
	}

	// info 光标行下方的续行内容
	for (let y = absoluteCursorY + 1; y < buffer.baseY + rows; y++) {
		const belowCursorLine = buffer.getLine(y);
		const lineText = belowCursorLine?.translateToString(true);
		if (!lineText || !belowCursorLine) {
			break;
		}
		if (shellType === 'fish') {
			value += lineText;
		} else if (continuationPrompt === undefined || lineContainsContinuationPrompt(lineText, continuationPrompt)) {
			value += `\n${trimContinuationPrompt(lineText, continuationPrompt)}`;
		} else {
			value += lineText;
		}
	}

	return { value, cursorIndex, line };
}

/** 尾部空白校正入参 */
export interface AdjustTrailingWhitespaceParams {
	/** 本次推导出的命令行文本 */
	value: string;
	/** 本次光标索引 */
	cursorIndex: number;
	/** 上一次的命令行文本 */
	previousValue: string;
	/** 上一次的光标索引 */
	previousCursorIndex: number;
	/** 最近一次用户输入 */
	lastUserInput: string;
	/** 续行提示符 */
	continuationPrompt: string | undefined;
}

/**
 * 校正命令行尾部空白：退格 / 删除 / 空格 / 光标中间插入等场景下，
 * 缓冲区无法反映「不可见尾部空格」，需按输入序列回溯修正。
 */
export function adjustTrailingWhitespace(params: AdjustTrailingWhitespaceParams): string {
	const { cursorIndex, previousValue, previousCursorIndex, lastUserInput, continuationPrompt } = params;
	let value = params.value;
	let trailingWhitespace = previousValue.length - previousValue.trimEnd().length;

	if (lastUserInput === '\x7F' && cursorIndex === previousCursorIndex - 1) {
		if (previousValue.trimEnd().length > value.trimEnd().length && value.trimEnd().length <= cursorIndex) {
			trailingWhitespace = Math.max(previousValue.length - 1 - value.trimEnd().length, 0);
		} else {
			trailingWhitespace = Math.max(trailingWhitespace - 1, 0);
		}
	}

	if (lastUserInput === '\x1b[3~' && cursorIndex === previousCursorIndex) {
		trailingWhitespace = Math.max(trailingWhitespace - 1, 0);
	}

	const valueLines = value.split('\n');
	const isMultiLine = valueLines.length > 1;
	const valueEndTrimmed = value.trimEnd();
	if (!isMultiLine) {
		if (valueEndTrimmed.length < value.length) {
			if (lastUserInput === ' ' && cursorIndex > valueEndTrimmed.length && cursorIndex > previousCursorIndex) {
				trailingWhitespace += 1;
			}
			trailingWhitespace = Math.max(cursorIndex - valueEndTrimmed.length, trailingWhitespace, 0);
		}
		const charBeforeCursor = cursorIndex === 0 ? '' : value[cursorIndex - 1];
		if (trailingWhitespace > 0 && cursorIndex === previousCursorIndex + 1 && lastUserInput !== '' && charBeforeCursor !== ' ') {
			trailingWhitespace = previousValue.length - previousCursorIndex;
		}
	}

	if (isMultiLine) {
		valueLines[valueLines.length - 1] = valueLines.at(-1)?.trimEnd() ?? '';
		const continuationOffset = (valueLines.length - 1) * (continuationPrompt?.length ?? 0);
		trailingWhitespace = Math.max(0, cursorIndex - value.length - continuationOffset);
	}

	value = `${valueLines.map((e) => e.trimEnd()).join('\n')}${' '.repeat(trailingWhitespace)}`;
	return value;
}
