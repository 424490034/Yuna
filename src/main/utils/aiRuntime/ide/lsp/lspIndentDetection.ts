/**
 * lspIndentDetection — 从文件内容推断缩进风格与空格步长。
 * 仅做纯文本分析，未命中的字段留空，由合并层按优先级回退。
 */

/** 内容缩进侦测结果（未命中字段留空，交由上层按优先级回退） */
export interface DetectedIndent {
	/** 空格缩进宽度（制表符缩进时不臆测显示宽度） */
	tabSize?: number;
	/** 是否使用空格缩进 */
	insertSpaces?: boolean;
}

/** 空格缩进步长下限（仅在整份文件都使用 1 空格时采纳） */
const MIN_VALID_STEP = 1;

/** 空格缩进步长上限，超出视为深缩进或续行噪声 */
const MAX_VALID_STEP = 8;

/** 跨行扫描状态（块注释与模板字符串需要跨行保持） */
interface LineScanState {
	/** 是否处于块注释内部 */
	inBlockComment: boolean;
	/** 是否处于模板字符串内部 */
	inTemplate: boolean;
}

/** 扫描单行并更新跨行状态，字符串/模板/行注释内的注释符号不算注释 */
function scanLine(line: string, state: LineScanState): void {
	/** 当前字符下标 */
	let index = 0;
	/** 当前字符串的结束符；空串表示不在字符串内部 */
	let quote = '';
	while (index < line.length) {
		/** 当前字符 */
		const char = line[index];
		/** 下一个字符 */
		const next = line[index + 1];
		if (state.inBlockComment) {
			if (char === '*' && next === '/') {
				state.inBlockComment = false;
				index += 2;
				continue;
			}
			index += 1;
			continue;
		}
		if (state.inTemplate) {
			if (char === '\\') {
				index += 2;
				continue;
			}
			if (char === '`') {
				state.inTemplate = false;
			}
			index += 1;
			continue;
		}
		if (quote !== '') {
			if (char === '\\') {
				index += 2;
				continue;
			}
			if (char === quote) {
				quote = '';
			}
			index += 1;
			continue;
		}
		if (char === '/' && next === '/') {
			return;
		}
		if (char === '/' && next === '*') {
			state.inBlockComment = true;
			index += 2;
			continue;
		}
		if (char === "'" || char === '"') {
			quote = char;
			index += 1;
			continue;
		}
		if (char === '`') {
			state.inTemplate = true;
			index += 1;
			continue;
		}
		index += 1;
	}
}

/** 判断行首缩进风格；空缩进或空格混 tab 的歧义行返回 undefined */
function classifyIndent(leading: string): 'tab' | 'space' | undefined {
	if (leading.length === 0) {
		return undefined;
	}
	if (leading[0] === '\t') {
		return 'tab';
	}
	if (leading.includes('\t')) {
		return undefined;
	}
	return 'space';
}

/** 取出现次数最多的非 1 增量；1 空格视为续行噪声，仅在无其他步长时采用 */
function mostFrequentStep(stepCounts: Map<number, number>): number {
	/** 当前最优步长（不含 1 空格） */
	let best = 0;
	/** 当前最优步长的出现次数 */
	let bestCount = 0;
	/** 1 空格步长的出现次数 */
	let oneCount = 0;
	for (const [step, count] of stepCounts) {
		if (step === 1) {
			oneCount = count;
			continue;
		}
		if (count > bestCount || (count === bestCount && step < best)) {
			best = step;
			bestCount = count;
		}
	}
	if (best > 0) {
		return best;
	}
	return oneCount > 0 ? 1 : 0;
}

/** 无有效增量时取最小缩进宽度；存在多空格候选时忽略 1 空格噪声 */
function smallestIndentWidth(widths: number[]): number {
	/** 最小的多空格缩进宽度 */
	let best = 0;
	/** 是否出现过 1 空格缩进 */
	let hasSingle = false;
	for (const width of widths) {
		if (width < MIN_VALID_STEP || width > MAX_VALID_STEP) {
			continue;
		}
		if (width === 1) {
			hasSingle = true;
			continue;
		}
		if (best === 0 || width < best) {
			best = width;
		}
	}
	if (best > 0) {
		return best;
	}
	return hasSingle ? 1 : 0;
}

/**
 * 从内容探测缩进风格与空格步长。
 *
 * 风格按有效缩进行的票数决定，票数并列时沿用首个缩进行，避免被单行续行带偏；
 * 步长只统计相邻缩进行的正增量，首个缩进行仅作为基线，深缩进与续行不会决定宽度；
 * 块注释与模板字符串的跨行内容整体跳过，字符串内的注释符号不会触发跳过。
 */
export function detectIndentFromContent(content: string): DetectedIndent {
	if (content.length === 0) {
		return {};
	}

	/** 跨行扫描状态 */
	const state: LineScanState = { inBlockComment: false, inTemplate: false };
	/** 首个有效缩进风格，用于票数并列时定风格 */
	let firstStyle: 'tab' | 'space' | undefined;
	/** 制表符缩进行票数 */
	let tabVotes = 0;
	/** 空格缩进行票数 */
	let spaceVotes = 0;
	/** 是否已经越过首个缩进行 */
	let sawFirstIndent = false;
	/** 上一条参与统计的行的空格宽度 */
	let prevWidth = 0;
	/** 已参与统计的空格缩进宽度 */
	const widths: number[] = [];
	/** 缩进增量 → 出现行数 */
	const stepCounts = new Map<number, number>();

	for (const line of content.split(/\r?\n/)) {
		// info 行首已处于块注释或模板字符串时，整行属于续行，不参与缩进统计
		const startsInContinuation = state.inBlockComment || state.inTemplate;
		scanLine(line, state);
		if (startsInContinuation) {
			continue;
		}
		const body = line.trim();
		if (body.length === 0) {
			// info 空白行不携带缩进信号，重置基线避免跨块累计
			prevWidth = 0;
			continue;
		}

		const leading = /^[ \t]*/.exec(line)?.[0] ?? '';
		const style = classifyIndent(leading);
		if (style === undefined) {
			// info 无缩进行与歧义缩进行不提供有效信号
			if (leading.length === 0) {
				prevWidth = 0;
			}
			continue;
		}
		if (style === 'tab') {
			tabVotes += 1;
			firstStyle ??= 'tab';
			continue;
		}

		spaceVotes += 1;
		firstStyle ??= 'space';
		const width = leading.length;
		widths.push(width);
		if (!sawFirstIndent) {
			// info 首个缩进行可能是深缩进或续行，仅作为基线而不计入步长
			sawFirstIndent = true;
			prevWidth = width;
			continue;
		}
		if (width > prevWidth) {
			const step = width - prevWidth;
			if (step >= MIN_VALID_STEP && step <= MAX_VALID_STEP) {
				stepCounts.set(step, (stepCounts.get(step) ?? 0) + 1);
			}
		}
		prevWidth = width;
	}

	/** 内容缩进侦测结果 */
	const result: DetectedIndent = {};
	if (tabVotes > 0 || spaceVotes > 0) {
		// info 风格按行票数决定，票数并列时沿用首个有效缩进风格
		const useSpaces = spaceVotes === tabVotes ? firstStyle === 'space' : spaceVotes > tabVotes;
		result.insertSpaces = useSpaces;
		if (useSpaces) {
			const unit = mostFrequentStep(stepCounts) || smallestIndentWidth(widths);
			if (unit >= MIN_VALID_STEP && unit <= MAX_VALID_STEP) {
				result.tabSize = unit;
			}
		}
	}
	return result;
}
