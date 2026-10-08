/**
 * promptInputFormatting：提示符输入模型的纯格式化与快照构造。
 * 与模型类解耦，便于复用与单测：状态快照、用户可读串。
 */

import type { PromptInputModelState } from './promptInputTypes';

/**
 * 构造状态快照：prefix 为光标前文本，suffix 为光标到 ghost text 起点之间的文本。
 */
export function buildPromptState(
	value: string,
	cursorIndex: number,
	ghostTextIndex: number,
): PromptInputModelState {
	return Object.freeze({
		value,
		prefix: value.substring(0, cursorIndex),
		suffix: value.substring(cursorIndex, ghostTextIndex === -1 ? undefined : ghostTextIndex),
		cursorIndex,
		ghostTextIndex,
	});
}

/**
 * 生成用户可读串：`|` 表示光标，`[` `]` 包裹 ghost text（自动补全建议）。
 * @param emptyStringWhenEmpty 空输入串为 `|` 时返回空串
 */
export function formatPromptCombinedString(
	value: string,
	cursorIndex: number,
	ghostTextIndex: number,
	emptyStringWhenEmpty: boolean,
): string {
	const text = value.replaceAll('\n', '\u23CE');
	if (cursorIndex === -1) {
		return text;
	}
	let result = `${text.substring(0, cursorIndex)}|`;
	if (ghostTextIndex !== -1) {
		result += `${text.substring(cursorIndex, ghostTextIndex)}[`;
		result += `${text.substring(ghostTextIndex)}]`;
	} else {
		result += text.substring(cursorIndex);
	}
	if (result === '|' && emptyStringWhenEmpty) {
		return '';
	}
	return result;
}
