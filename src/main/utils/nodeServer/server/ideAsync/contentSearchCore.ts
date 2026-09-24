/**
 * contentSearchCore — 全文搜索/替换主进程纯函数（无 IO 依赖）。
 *
 * - applyPreserveCase / buildReplacer：替换器构造（从 contentSearchRpc 抽取）
 * - isPathInsideRoot：根内路径守卫（修复兄弟目录前缀误判）
 * - resolveDirUnderRoot：目录范围解析（防绝对路径与 .. 穿越逃逸）
 */

import path from 'node:path';

/** 替换器选项（与 RPC 层 ContentSearchOptions 的替换相关字段结构对齐） */
export interface ReplacerOptions {
	/** 区分大小写 */
	matchCase?: boolean;
	/** 全字匹配 */
	wholeWord?: boolean;
	/** 正则模式 */
	isRegex?: boolean;
	/** 保留大小写替换（按原匹配形态套用替换文本） */
	preserveCase?: boolean;
	/** 替换文本（正则模式支持 $1 组引用） */
	replacement?: string;
}

/** preserveCase：按原匹配形态套用替换文本（全大写/首字母大写/原样） */
export function applyPreserveCase(matched: string, replacement: string): string {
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

/** 词字符判定（字母/数字/下划线；全字匹配边界检查用） */
function isWordChar(ch: string | undefined): boolean {
	return ch !== undefined && /[A-Za-z0-9_]/.test(ch);
}

/** 词边界检查：命中段前后字符均非词字符（串首/串尾视为边界） */
function isWordBoundary(hay: string, start: number, end: number): boolean {
	return !isWordChar(hay[start - 1]) && !isWordChar(hay[end]);
}

/** 构造替换器：输入文本 → { 替换后文本, 替换次数 }（正则/字面量双路径） */
export function buildReplacer(query: string, opts: ReplacerOptions): (text: string) => { text: string; count: number } {
	const flags = `g${opts.matchCase ? '' : 'i'}`;
	if (opts.isRegex) {
		// wholeWord：正则包非捕获词边界（不改变 $1 组引用序号）
		const source = opts.wholeWord ? `\\b(?:${query})\\b` : query;
		let re: RegExp;
		try {
			re = new RegExp(source, flags);
		} catch {
			return (text) => ({ text, count: 0 });
		}
		const replacement = String(opts.replacement ?? '');
		const preserve = opts.preserveCase === true;
		return (text) => {
			const matches = text.match(new RegExp(re.source, flags.replace('g', '')));
			const count = matches?.length ?? 0;
			// info $1 组引用需对单匹配先做非全局 replace 展开（函数形式不解析 $ 占位）
			const reNonGlobal = new RegExp(re.source, flags.replace('g', ''));
			return {
				text: count > 0
					? text.replace(re, (m) => (preserve ? applyPreserveCase(m, m.replace(reNonGlobal, replacement)) : m.replace(reNonGlobal, replacement)))
					: text,
				count,
			};
		};
	}
	// 字面量路径：统一手动扫描（matchCase 决定折叠；wholeWord 按边界字符过滤）
	const needle = query;
	const replacement = String(opts.replacement ?? '');
	const preserve = opts.preserveCase === true;
	return (text) => {
		if (!needle) {
			return { text, count: 0 };
		}
		const hay = opts.matchCase ? text : text.toLowerCase();
		const part = opts.matchCase ? needle : needle.toLowerCase();
		const parts: string[] = [];
		let count = 0;
		let cursor = 0;
		let idx = hay.indexOf(part, cursor);
		while (idx >= 0) {
			const end = idx + needle.length;
			if (!opts.wholeWord || isWordBoundary(hay, idx, end)) {
				const matched = text.slice(idx, end);
				parts.push(text.slice(cursor, idx), preserve ? applyPreserveCase(matched, replacement) : replacement);
				count += 1;
				cursor = end;
			} else {
				// 非独立词命中：保留原文，从下一字符继续扫描
				parts.push(text.slice(cursor, idx + 1));
				cursor = idx + 1;
			}
			idx = hay.indexOf(part, cursor);
		}
		if (count === 0) {
			return { text, count: 0 };
		}
		parts.push(text.slice(cursor));
		return { text: parts.join(''), count };
	};
}

/** 根内路径守卫：abs 解析后必须等于 root 或位于 root 分隔符前缀之下（win32 忽略大小写） */
export function isPathInsideRoot(rootAbs: string, abs: string): boolean {
	const root = path.resolve(rootAbs);
	const target = path.resolve(abs);
	if (process.platform === 'win32') {
		const r = root.toLowerCase();
		const t = target.toLowerCase();
		return t === r || t.startsWith(r + path.sep);
	}
	return target === root || target.startsWith(root + path.sep);
}

/** 目录范围解析：dirRel 限制在 root 之内；空串返回根，绝对路径或含 '..' 段返回 null */
export function resolveDirUnderRoot(rootAbs: string, dirRel: string): string | null {
	const root = path.resolve(rootAbs);
	const rel = String(dirRel ?? '').replace(/\\/g, '/').trim();
	if (!rel) {
		return root;
	}
	// 绝对路径（盘符或 / 开头）一律拒绝，禁止范围外定位
	if (/^[a-zA-Z]:[\\/]/.test(rel) || rel.startsWith('/')) {
		return null;
	}
	const segments = rel.split('/');
	for (const seg of segments) {
		if (seg === '..') {
			return null;
		}
	}
	const cleaned = segments.filter((seg) => seg.length > 0 && seg !== '.');
	const joined = path.join(root, ...cleaned);
	if (!isPathInsideRoot(root, joined)) {
		return null;
	}
	return joined;
}
