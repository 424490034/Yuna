/**
 * ask 表单行内片段工具：不依赖 DOM 解析器，供渲染层与主进程共用。
 */
import type { FormSpan, FormSpanStyle } from './types';

/** 追加行内片段，样式一致时合并 */
export function appendSpan(
	spans: FormSpan[],
	text: string,
	style: FormSpanStyle | undefined,
): void {
	if (!text) {
		return;
	}
	const last = spans[spans.length - 1];
	if (last && last.style === style) {
		last.text += text;
		return;
	}
	spans.push(style ? { text, style } : { text });
}

/** 按 HTML 排版规则折叠空白：连续空白合并，硬换行两侧空格消失，首尾裁剪 */
export function normalizeSpans(spans: FormSpan[]): FormSpan[] {
	const out: FormSpan[] = [];
	for (const span of spans) {
		const text = span.text.replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n');
		appendSpan(out, text, span.style);
	}
	const first = out[0];
	if (first) {
		first.text = first.text.replace(/^\s+/, '');
	}
	const last = out[out.length - 1];
	if (last) {
		last.text = last.text.replace(/\s+$/, '');
	}
	return out.filter((span) => span.text !== '');
}

/** 行内片段的纯文本 */
export function spansText(spans: readonly FormSpan[]): string {
	return spans.map((span) => span.text).join('');
}
