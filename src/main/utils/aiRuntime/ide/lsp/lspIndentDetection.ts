/**
 * lspIndentDetection — 从文件内容推断缩进风格与空格步长。
 *
 * 仅做纯文本分析，不访问磁盘；未命中的字段留空，由格式化参数合并层按优先级回退。
 */

/** 内容缩进侦测结果（未命中字段留空，交由上层按优先级回退） */
export interface DetectedIndent {
	/** 空格缩进宽度（制表符缩进时不臆测显示宽度） */
	tabSize?: number;
	/** 是否使用空格缩进 */
	insertSpaces?: boolean;
}

/**
 * 从内容探测缩进风格与空格步长。
 *
 * 首个有效缩进行决定 tab / space；空格缩进取相邻行最常见的缩进增量作为步长
 * （2/4/6 文件报 2，4/8 文件报 4），避免单行 1 空格把整档宽度拉低。块注释续行
 * （` * …`）不参与判断，防止 JSDoc 把 tab 文件误判为空格；模板字符串与
 * 续行的一次性宽度由众数自然过滤。未命中的字段不填，交由 editorconfig 与
 * 语言无关回退决定，确保不会用嗅探噪声覆盖显式配置。
 */
export function detectIndentFromContent(content: string): DetectedIndent {
	if (content.length === 0) {
		return {};
	}

	/** 是否使用空格缩进（首个有效缩进行决定后不再反转） */
	let insertSpaces: boolean | undefined;
	/** 是否处于块注释内部 */
	let inBlockComment = false;
	/** 上一条参与统计的行的空格宽度 */
	let prevWidth = 0;
	/** 缩进增量 → 出现行数 */
	const steps = new Map<number, number>();

	for (const line of content.split(/\r?\n/)) {
		const body = line.trim();
		// info 空白行不携带缩进信号
		if (body.length === 0) {
			continue;
		}
		if (inBlockComment) {
			if (body.includes('*/')) {
				inBlockComment = false;
			}
			continue;
		}
		// info 块注释起始行本身按代码缩进统计，仅跳过其续行
		if (body.startsWith('/*') && !body.includes('*/', 2)) {
			inBlockComment = true;
		}

		const leading = /^[ \t]*/.exec(line)?.[0] ?? '';
		if (leading.length === 0) {
			// info 无缩进行的宽度归零，使后续重新缩进能形成有效步长
			prevWidth = 0;
			continue;
		}
		// info 以 tab 开头视为 tab 缩进（其后的空格不计入缩进步长）
		if (leading[0] === '\t') {
			insertSpaces ??= false;
			continue;
		}
		// info 空格后混入 tab 属歧义缩进，跳过该行避免污染步长
		if (leading.includes('\t')) {
			continue;
		}

		insertSpaces ??= true;
		const width = leading.length;
		if (width > prevWidth) {
			const step = width - prevWidth;
			steps.set(step, (steps.get(step) ?? 0) + 1);
		}
		prevWidth = width;
	}

	const result: DetectedIndent = {};
	if (insertSpaces !== undefined) {
		result.insertSpaces = insertSpaces;
	}
	if (insertSpaces === true) {
		const unit = mostFrequentStep(steps);
		if (unit > 0) {
			result.tabSize = unit;
		}
	}
	return result;
}

/** 取出现次数最多的缩进增量；次数并列时取较小值，无样本返回 0 */
function mostFrequentStep(steps: Map<number, number>): number {
	/** 当前最优步长 */
	let best = 0;
	/** 当前最优步长的出现次数 */
	let bestCount = 0;
	for (const [step, count] of steps) {
		if (count > bestCount || (count === bestCount && step < best)) {
			best = step;
			bestCount = count;
		}
	}
	return best;
}
