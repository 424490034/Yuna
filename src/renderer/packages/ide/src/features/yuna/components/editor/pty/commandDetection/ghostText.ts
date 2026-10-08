/**
 * ghostText：命令行 ghost text（自动补全灰字）识别。
 * 通过单元格样式（斜体/暗淡，或与命令起始单元格样式不一致的连续区间）
 * 定位补全建议文本的起始索引，使命令行提取能剔除 pwsh 等 shell 的灰色补全内容。
 */

import type { IBuffer, IBufferCell, IBufferLine } from '@xterm/xterm';

/** 该单元格是否呈现为 ghost text 样式（斜体或暗淡） */
function isCellStyledLikeGhostText(cell: IBufferCell): boolean {
	return !!(cell.isItalic() || cell.isDim());
}

/** 两个单元格的前景/背景/字重/字形等样式是否一致 */
function cellStylesMatch(a: IBufferCell | undefined, b: IBufferCell | undefined): boolean {
	if (!a || !b) {
		return false;
	}
	return (
		a.getFgColor() === b.getFgColor() &&
		a.getBgColor() === b.getBgColor() &&
		a.isBold() === b.isBold() &&
		a.isItalic() === b.isItalic() &&
		a.isDim() === b.isDim() &&
		a.isUnderline() === b.isUnderline() &&
		a.isBlink() === b.isBlink() &&
		a.isInverse() === b.isInverse() &&
		a.isInvisible() === b.isInvisible() &&
		a.isStrikethrough() === b.isStrikethrough() &&
		a.isOverline() === b.isOverline() &&
		a.getBgColorMode() === b.getBgColorMode() &&
		a.getFgColorMode() === b.getFgColorMode()
	);
}

/** 将单元格样式序列化为可比较的字符串键 */
function getCellStyleAsString(cell: IBufferCell): string {
	return `${cell.getFgColor()}${cell.getBgColor()}${cell.isBold()}${cell.isItalic()}${cell.isDim()}${cell.isUnderline()}${cell.isBlink()}${cell.isInverse()}${cell.isInvisible()}${cell.isStrikethrough()}${cell.isOverline()}${cell.getFgColorMode()}${cell.getBgColorMode()}`;
}

/** 位置前方连续 5 个以上空白单元格，判定为右提示符区域 */
function isPositionRightPrompt(line: IBufferLine, position: number, commandStartX: number): boolean {
	let count = 0;
	for (let i = position - 1; i >= commandStartX; i--) {
		const cell = line.getCell(i);
		if (!cell || cell.getChars().trim().length === 0) {
			count += 1;
			if (count >= 5) {
				return true;
			}
		} else {
			count = 0;
		}
	}
	return false;
}

/** 高级扫描：以样式不一致的连续区间判定 ghost text 起点（普通斜体/暗淡之外的情况） */
function scanForGhostTextAdvanced(args: {
	buffer: IBuffer;
	line: IBufferLine;
	cursorIndex: number;
	commandStartX: number;
	commandStartLine: number | undefined;
}): number {
	const { buffer, line, cursorIndex, commandStartX, commandStartLine } = args;
	let ghostTextIndex = -1;
	let currentPos = buffer.cursorX;

	// info 样式 -> 该样式出现的全部列，用于判断连续性
	const styleMap = new Map<string, number[]>();
	let lastNonWhitespaceCell = line.getCell(currentPos);
	let nextCell: IBufferCell | undefined = lastNonWhitespaceCell;

	while (nextCell && currentPos < line.length) {
		const styleKey = getCellStyleAsString(nextCell);
		styleMap.set(styleKey, [...(styleMap.get(styleKey) ?? []), currentPos]);
		nextCell = line.getCell(++currentPos);
		if (nextCell?.getChars().trim().length) {
			lastNonWhitespaceCell = nextCell;
		}
	}

	if (
		!lastNonWhitespaceCell?.getChars().trim().length ||
		cellStylesMatch(line.getCell(commandStartX), lastNonWhitespaceCell)
	) {
		return -1;
	}

	const positionsWithGhostStyle = styleMap.get(getCellStyleAsString(lastNonWhitespaceCell));
	if (positionsWithGhostStyle) {
		// info ghost text 必须起始于光标处或其后一位；其前若为右提示符区域则排除
		if (
			positionsWithGhostStyle[0] > buffer.cursorX + 1 &&
			isPositionRightPrompt(line, positionsWithGhostStyle[0], commandStartX)
		) {
			return -1;
		}
		// info 样式区间必须连续，否则可能是语法高亮而非 ghost text
		for (let i = 1; i < positionsWithGhostStyle.length; i++) {
			if (positionsWithGhostStyle[i] !== positionsWithGhostStyle[i - 1] + 1) {
				return -1;
			}
		}
		// info 光标仍在命令起始行时，相对列需减去命令起始列；否则使用绝对列
		if (buffer.baseY + buffer.cursorY === commandStartLine) {
			ghostTextIndex = positionsWithGhostStyle[0] - commandStartX;
		} else {
			ghostTextIndex = positionsWithGhostStyle[0];
		}
	}

	// info 光标前若存在同样式单元格，说明该文本非 ghost text
	if (ghostTextIndex !== -1) {
		for (let checkPos = buffer.cursorX; checkPos >= commandStartX; checkPos--) {
			const checkCell = line.getCell(checkPos);
			if (!checkCell || checkCell.getChars().length === 0) {
				continue;
			}
			if (checkCell.getCode() !== 0 && cellStylesMatch(lastNonWhitespaceCell, checkCell)) {
				return -1;
			}
		}
	}

	return ghostTextIndex >= cursorIndex ? ghostTextIndex : -1;
}

/**
 * 扫描 ghost text 起始索引；无则返回 -1。
 * @param value 当前完整命令行文本（含可能的 ghost text）
 */
export function scanForGhostText(args: {
	buffer: IBuffer;
	line: IBufferLine;
	cursorIndex: number;
	commandStartX: number;
	commandStartLine: number | undefined;
	value: string;
}): number {
	const { buffer, line, cursorIndex, commandStartX, commandStartLine, value } = args;
	if (!value.trim().length) {
		return -1;
	}
	let ghostTextIndex = -1;
	let proceedWithGhostTextCheck = false;

	// info 光标前最后一个非空白单元格若非 ghost 样式，才继续向后扫描
	let x = buffer.cursorX;
	while (x > 0) {
		const cell = line.getCell(--x);
		if (!cell) {
			break;
		}
		if (cell.getChars().trim().length > 0) {
			proceedWithGhostTextCheck = !isCellStyledLikeGhostText(cell);
			break;
		}
	}

	if (proceedWithGhostTextCheck) {
		let potentialGhostIndexOffset = 0;
		let cx = buffer.cursorX;
		while (cx < line.length) {
			const cell = line.getCell(cx++);
			if (!cell || cell.getCode() === 0) {
				break;
			}
			if (isCellStyledLikeGhostText(cell)) {
				ghostTextIndex = cursorIndex + potentialGhostIndexOffset;
				break;
			}
			potentialGhostIndexOffset += cell.getChars().length;
		}
	}

	if (ghostTextIndex === -1) {
		ghostTextIndex = scanForGhostTextAdvanced({
			buffer,
			line,
			cursorIndex,
			commandStartX,
			commandStartLine,
		});
	}

	return ghostTextIndex;
}
