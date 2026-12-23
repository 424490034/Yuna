/**
 * contentReplaceUtils — 全文替换纯函数（渲染层）。
 *
 * 与主进程 contentSearchRpc.buildReplacer 同语义：文本/正则双模式、
 * 大小写折叠、$1 组引用（正则模式）；供激活编辑器缓冲替换与替换预览共用。
 */

/** 替换选项（与搜索面板共享开关语义） */
export interface TextReplaceOptions {
	query: string;
	replacement: string;
	matchCase?: boolean;
	wholeWord?: boolean;
	isRegex?: boolean;
	/** 保留大小写：按原匹配形态套用替换文本（全大写→全大写；首字母大写→首字母大写） */
	preserveCase?: boolean;
}

/** 替换结果：替换后文本与命中次数 */
export interface TextReplaceResult {
	text: string;
	count: number;
}

/** wholeWord 语义展开：非正则模式下为 needle 两侧加词边界（正则模式下由 rg/用户表达式自身表达） */
function applyWholeWord(query: string, wholeWord: boolean, isRegex: boolean): string {
	if (!wholeWord || isRegex) {
		return query;
	}
	return `\\b${query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`;
}

/** preserveCase：按原匹配形态套用替换文本（全大写/首字母大写/原样） */
function applyPreserveCase(matched: string, replacement: string): string {
	if (!matched || !replacement) {
		return replacement;
	}
	if (matched.length > 1 && matched === matched.toUpperCase() && matched !== matched.toLowerCase()) {
		return replacement.toUpperCase();
	}
	if (matched[0] === matched[0].toUpperCase() && matched[0] !== matched[0].toLowerCase()) {
		return replacement.charAt(0).toUpperCase() + replacement.slice(1);
	}
	return replacement;
}

/**
 * 构建替换器：输入原文返回替换后文本与命中次数。
 * 正则模式支持 $1 组引用；非正则模式按字符串匹配（不区分大小写时逐段折叠定位）。
 */
export function buildTextReplacer(opts: TextReplaceOptions): (text: string) => TextReplaceResult {
	const replacement = opts.replacement;
	// preserveCase 开启时按原匹配形态套用替换文本；关闭时直接用展开后的替换文本（正则 $1 已展开）
	const adapt = (matched: string, expanded: string): string =>
		opts.preserveCase ? applyPreserveCase(matched, expanded) : expanded;
	if (opts.isRegex) {
		const source = applyWholeWord(opts.query, opts.wholeWord === true, true);
		let re: RegExp | null = null;
		try {
			re = new RegExp(source, `g${opts.matchCase ? '' : 'i'}`);
		} catch {
			// 非法正则由输入侧校验拦截，此处返回恒等替换器兜底
			re = null;
		}
		return (text: string): TextReplaceResult => {
			if (!re) {
				return { text, count: 0 };
			}
			// info 计数用带 g 的 match（仅返回全匹配数组，长度=命中次数）
			const matches = text.match(re);
			const count = matches?.length ?? 0;
			// info $1 组引用需对单匹配先做非全局 replace 展开（函数形式不解析 $ 占位）
			const reNonGlobal = new RegExp(re.source, re.flags.replace('g', ''));
			return {
				text: count > 0 ? text.replace(re, (m) => adapt(m, m.replace(reNonGlobal, replacement))) : text,
				count,
			};
		};
	}
	if (opts.wholeWord) {
		const re = new RegExp(applyWholeWord(opts.query, true, false), `g${opts.matchCase ? '' : 'i'}`);
		return (text: string): TextReplaceResult => {
			const matches = text.match(re);
			const count = matches?.length ?? 0;
			return { text: count > 0 ? text.replace(re, (m) => adapt(m, replacement)) : text, count };
		};
	}
	const needle = opts.query;
	return (text: string): TextReplaceResult => {
		if (!needle) {
			return { text, count: 0 };
		}
		// 不区分大小写：按小写折叠逐段定位拼接（保留原文其余部分）
		if (!opts.matchCase) {
			const lowerText = text.toLowerCase();
			const lowerNeedle = needle.toLowerCase();
			let idx = lowerText.indexOf(lowerNeedle);
			if (idx < 0) {
				return { text, count: 0 };
			}
			const parts: string[] = [];
			let count = 0;
			let cursor = 0;
			while (idx >= 0) {
				parts.push(text.slice(cursor, idx), adapt(text.slice(idx, idx + needle.length), replacement));
				count += 1;
				cursor = idx + needle.length;
				idx = lowerText.indexOf(lowerNeedle, cursor);
			}
			parts.push(text.slice(cursor));
			return { text: parts.join(''), count };
		}
		const count = text.split(needle).length - 1;
		return { text: count > 0 ? text.split(needle).join(replacement) : text, count };
	};
}

/** 校验正则合法性（非法返回错误信息；合法返回 null） */
export function validateRegex(query: string, matchCase: boolean): string | null {
	try {
		new RegExp(query, matchCase ? '' : 'i');
		return null;
	} catch (e) {
		return e instanceof Error ? e.message : String(e);
	}
}

/** 单条匹配定位（line 1-based；ranges 为行内 0-based 区间） */
export interface MatchLocation {
	line: number;
	ranges: Array<{ start: number; end: number }>;
}

/**
 * 在全文文本中定位指定匹配并替换首个区间（内容校验失败返回 null 防错位）。
 * expected 提供时先校验命中区间内容与搜索快照一致（正则 $1 引用由 replacementResolver 解析）。
 */
export function replaceMatchAt(
	text: string,
	location: MatchLocation,
	replacementResolver: (matchedText: string) => string,
	expected?: string,
): { text: string; count: number } | null {
	const lines = text.split('\n');
	const lineText = lines[location.line - 1];
	const range = location.ranges[0];
	if (typeof lineText !== 'string' || !range || range.start < 0 || range.end > lineText.length || range.start >= range.end) {
		return null;
	}
	const matched = lineText.slice(range.start, range.end);
	if (expected !== undefined && matched !== expected) {
		return null;
	}
	const nextLine = lineText.slice(0, range.start) + replacementResolver(matched) + lineText.slice(range.end);
	lines[location.line - 1] = nextLine;
	return { text: lines.join('\n'), count: 1 };
}

/**
 * 单条替换入口：按搜索快照位置定位并替换一处。
 * 正则模式下 $N 组引用对命中文本原生解析；expected 提供时做内容一致性校验。
 */
export function replaceOneMatch(
	text: string,
	opts: TextReplaceOptions,
	location: MatchLocation,
	expected?: string,
): { text: string; count: number } | null {
	let resolver: (matched: string) => string = (matched) =>
		opts.preserveCase ? applyPreserveCase(matched, opts.replacement) : opts.replacement;
	if (opts.isRegex) {
		try {
			const re = new RegExp(opts.query, opts.matchCase ? '' : 'i');
			resolver = (matched: string) => {
				const expanded = matched.replace(re, opts.replacement);
				return opts.preserveCase ? applyPreserveCase(matched, expanded) : expanded;
			};
		} catch {
			// 非法正则由输入侧拦截；此处按字面替换兜底
		}
	}
	return replaceMatchAt(text, location, resolver, expected);
}
