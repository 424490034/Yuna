/**
 * 已完成思考正文的「仅 prose」提取。
 *
 * 目标：把思考里夹杂的围栏代码、纯 JSON / 工具输出块、过长表格等非自然语言内容剔除，
 * 只保留自然语言段落与行内代码。提取结果为空时回退原文，避免思考区块整体空白。
 */

/** 长表格行数阈值：数据行超过该值视为非 prose */
const MAX_TABLE_ROWS = 8;

/** 长表格字符阈值：表格块总字符超过该值视为非 prose */
const MAX_TABLE_CHARS = 1200;

/** 工具输出判定阈值：机器行占比达到该值视为工具输出块 */
const TOOL_OUTPUT_MACHINE_RATIO = 0.8;

/** 围栏起始状态 */
interface FenceState {
	/** 围栏字符：反引号或波浪线 */
	char: string;
	/** 围栏连续字符数 */
	length: number;
}

/** 识别围栏起始行 */
function parseFenceOpen(line: string): FenceState | null {
	// info 允许行首空白，围栏后允许带语言标识
	const match = /^\s*(`{3,}|~{3,})/.exec(line);
	if (!match) {
		return null;
	}
	return { char: match[1]![0]!, length: match[1]!.length };
}

/** 判断当前行是否闭合围栏 */
function isFenceClose(line: string, fence: FenceState): boolean {
	// info 闭合行只允许同种字符重复且无其他内容
	const trimmed = line.trim();
	if (trimmed.length < fence.length) {
		return false;
	}
	let count = 0;
	while (count < trimmed.length && trimmed[count] === fence.char) {
		count++;
	}
	return count >= fence.length && trimmed.slice(count).trim() === '';
}

/** 剔除围栏代码块（含起止围栏），用空行断开前后段落 */
function stripFencedCodeBlocks(markdown: string): string {
	// info 逐行扫描，围栏内全部跳过
	const lines = markdown.split(/\r?\n/);
	const output: string[] = [];
	let fence: FenceState | null = null;
	for (const line of lines) {
		if (fence) {
			if (isFenceClose(line, fence)) {
				fence = null;
			}
			continue;
		}
		const open = parseFenceOpen(line);
		if (open) {
			fence = open;
			// info 围栏移除后保留空行，避免前后段落粘连
			if (output.length > 0 && output[output.length - 1] !== '') {
				output.push('');
			}
			continue;
		}
		output.push(line);
	}
	return output.join('\n');
}

/** 判断整块是否为合法 JSON 对象或数组 */
function isJsonBlock(block: string): boolean {
	// info 仅处理首尾为花括号/方括号的完整块
	const trimmed = block.trim();
	const looksObject = trimmed.startsWith('{') && trimmed.endsWith('}');
	const looksArray = trimmed.startsWith('[') && trimmed.endsWith(']');
	if (!looksObject && !looksArray) {
		return false;
	}
	try {
		// info 解析成功即视为纯结构化数据
		const parsed: unknown = JSON.parse(trimmed);
		void parsed;
		return true;
	} catch {
		return false;
	}
}

/** 判断整块是否为 markdown 表格 */
function isTableBlock(block: string): boolean {
	// info 表格至少含表头、分隔行与一行数据
	const lines = block.split(/\r?\n/).filter((line) => line.trim().length > 0);
	if (lines.length < 2) {
		return false;
	}
	const separator = /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/.test(lines[1]!.trim());
	return separator && lines[0]!.includes('|');
}

/** 判断整块是否为过长表格 */
function isLongTableBlock(block: string): boolean {
	if (!isTableBlock(block)) {
		return false;
	}
	// info 2 行表头 + 分隔，其余为数据行
	const lines = block.split(/\r?\n/).filter((line) => line.trim().length > 0);
	const dataRows = Math.max(0, lines.length - 2);
	return dataRows > MAX_TABLE_ROWS || block.length > MAX_TABLE_CHARS;
}

/** 判断单行是否具备机器输出特征 */
function isMachineLine(line: string): boolean {
	// info 覆盖 diff、堆栈、日志时间戳、shell 提示符与 JSON 行
	return (
		/^(?:diff --git|index [0-9a-f]{7,}|@@\s|<<<<<<<|=======|>>>>>>>)/.test(line) ||
		/^\+\+\+ .+/.test(line) ||
		/^--- .+/.test(line) ||
		/^[+-]\S/.test(line) ||
		/^\s*at\s+\S+/.test(line) ||
		/^\[?\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(line) ||
		/^[$#>]\s/.test(line) ||
		/^(?:\{|\[)/.test(line)
	);
}

/** 判断单行是否具备自然语言句子特征 */
function isProseSentenceLine(line: string): boolean {
	// info 含中日韩文字直接视为自然语言
	if (/[\u3040-\u30ff\u3400-\u9fff]/.test(line)) {
		return true;
	}
	// info 多词且以句末标点结尾视为自然语言
	return /[.!?。！？]\s*$/.test(line) && line.split(/\s+/).filter(Boolean).length >= 4;
}

/** 判断整块是否为工具输出 */
function isToolOutputBlock(block: string): boolean {
	const lines = block.split(/\r?\n/).filter((line) => line.trim().length > 0);
	if (lines.length < 2) {
		return false;
	}
	// info 含自然语言句子时保守保留，避免误删正常说明
	if (lines.some((line) => isProseSentenceLine(line.trim()))) {
		return false;
	}
	// info 机器行占比达标才判定为工具输出
	const machineCount = lines.filter((line) => isMachineLine(line.trim())).length;
	return machineCount / lines.length >= TOOL_OUTPUT_MACHINE_RATIO;
}

/**
 * 从思考正文中提取纯 prose 内容。
 * @param markdown 完整思考正文
 * @returns 仅含自然语言段落与行内代码的文本；为空时回退原文
 */
export function extractProseOnlyThinking(markdown: string): string {
	if (!markdown || markdown.trim().length === 0) {
		return markdown;
	}
	// info 先整体剔除围栏代码块
	const withoutFences = stripFencedCodeBlocks(markdown);
	// info 再按空行切块逐块过滤
	const blocks = withoutFences.split(/\n{2,}/);
	const kept: string[] = [];
	for (const raw of blocks) {
		const block = raw.trim();
		if (block.length === 0) {
			continue;
		}
		if (isJsonBlock(block)) {
			continue;
		}
		if (isLongTableBlock(block)) {
			continue;
		}
		if (isToolOutputBlock(block)) {
			continue;
		}
		kept.push(block);
	}
	const result = kept.join('\n\n').trim();
	// info 提取为空时回退原文，保证思考区块不空白
	return result.length > 0 ? result : markdown;
}
