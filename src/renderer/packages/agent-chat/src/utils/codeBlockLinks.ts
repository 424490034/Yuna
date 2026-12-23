/**
 * 围栏代码块文本的 URL 切分（容错）。
 *
 * 块内 http(s) URL 切成可链接片段后渲染为整段锚点：长 URL 软换行产生的
 * 各视觉片段同属一个锚点，点击任意片段均打开完整 URL（换行片段互链）。
 */

/** 切分结果片段：url 片段由调用方渲染为链接，text 片段保持原样 */
export type CodeTextPart =
	| { kind: 'text'; text: string }
	| { kind: 'url'; url: string; raw: string };

/**
 * URL 识别规则：前置字符不能是字母/数字/`+`/`.`/`-`（避免把 base64、路径段误认成新 URL）；
 * 内容排除空白与引号尖括号反引号（控制字符由提取后的 strip 函数移除）。
 */
const CODE_URL_RE = /(?<![A-Za-z0-9+.-])https?:\/\/[^\s<>"'`]+/g;

/** URL 末尾不属于链接本身的标点 */
const CODE_URL_TRAILING_RE = /[.,;:!?]+$/;

/** 闭合括号与对应开括号 */
const CODE_URL_CLOSERS: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

/** 有效 URL 的最短长度（`https://` + 至少 1 个字符） */
const MIN_URL_LENGTH = 'https://'.length + 1;

/**
 * URL 末尾是否为没有匹配开括号的闭合括号（闭合括号只有配平属于 URL 时才保留）。
 * @param url 待判定 URL
 * @returns 不配平返回 true
 */
function endsWithUnbalancedCloser(url: string): boolean {
	const closer = url.charAt(url.length - 1);
	const opener = CODE_URL_CLOSERS[closer];
	if (opener === undefined) return false;
	return url.split(closer).length > url.split(opener).length;
}

/**
 * 移除字符串中的控制字符（DOM 文本理论上不含，防御畸形输入混入 href）。
 * @param input 原始匹配串
 * @returns 仅保留可打印字符的结果
 */
function stripControlChars(input: string): string {
	let out = '';
	for (const ch of input) {
		const code = ch.codePointAt(0) ?? 0;
		if (code > 0x1f && code !== 0x7f) {
			out += ch;
		}
	}
	return out;
}

/**
 * 修剪 URL 边界：先移除控制字符，再去掉尾部标点，最后循环剥掉不配平的闭合括号。
 * @param raw 原始匹配串
 * @returns 修剪后的 URL（可能为空串）
 */
function trimUrlBoundary(raw: string): string {
	let url = stripControlChars(raw).replace(CODE_URL_TRAILING_RE, '');
	while (endsWithUnbalancedCloser(url)) {
		url = url.slice(0, -1).replace(CODE_URL_TRAILING_RE, '');
	}
	return url;
}

/**
 * 把代码块文本按 http(s) URL 切成片段序列。
 * @param text 围栏代码块内的纯文本
 * @returns 片段数组；无有效 URL 时返回 null（调用方按原文本渲染）
 */
export function splitCodeTextByUrlParts(text: string): CodeTextPart[] | null {
	if (!text.includes('://')) return null;
	const parts: CodeTextPart[] = [];
	let cursor = 0;
	let matched = false;
	for (const match of text.matchAll(CODE_URL_RE)) {
		const url = trimUrlBoundary(match[0] ?? '');
		if (url.length < MIN_URL_LENGTH) continue;
		const start = match.index ?? 0;
		const end = start + url.length;
		if (start > cursor) {
			parts.push({ kind: 'text', text: text.slice(cursor, start) });
		}
		parts.push({ kind: 'url', url, raw: text.slice(start, end) });
		cursor = end;
		matched = true;
	}
	if (!matched) return null;
	if (cursor < text.length) {
		parts.push({ kind: 'text', text: text.slice(cursor) });
	}
	return parts;
}
