/**
 * commandBufferFormat：从终端缓冲区按标记区间提取命令行与输出文本。
 * 从命令对象实现中抽出，供完整命令与进行中命令共用。
 */

import type { IBuffer, IBufferLine, IMarker } from '@xterm/xterm';

/** 提取命令行：从命令起始标记到命令执行标记（含边界列） */
export function extractCommandLine(
	buffer: IBuffer,
	cols: number,
	commandStartMarker: IMarker | undefined,
	commandStartX: number | undefined,
	commandExecutedMarker: IMarker | undefined,
	commandExecutedX: number | undefined,
): string {
	if (!commandStartMarker || !commandExecutedMarker || commandStartX === undefined || commandExecutedX === undefined) {
		return '';
	}
	let content = '';
	for (let i = commandStartMarker.line; i <= commandExecutedMarker.line; i++) {
		const line = buffer.getLine(i);
		if (line) {
			content += line.translateToString(
				true,
				i === commandStartMarker.line ? commandStartX : 0,
				i === commandExecutedMarker.line ? commandExecutedX : cols,
			);
		}
	}
	return content;
}

/** 提取输出：命令执行标记到结束标记之间的内容，按软换行拼接 */
export function extractOutput(
	buffer: IBuffer,
	executedMarker: IMarker | undefined,
	endMarker: IMarker | undefined,
): string | undefined {
	if (!executedMarker || !endMarker || executedMarker.isDisposed || endMarker.isDisposed) {
		return undefined;
	}
	const startLine = executedMarker.line;
	const endLine = endMarker.line;
	if (startLine === endLine) {
		return undefined;
	}
	let output = '';
	let currentLine = '';
	let line: IBufferLine | undefined;
	for (let i = startLine; i < endLine; i++) {
		line = buffer.getLine(i);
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
	return output === '' ? undefined : output;
}
