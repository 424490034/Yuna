/**
 * ask 表单解析入口：把模型写的 HTML `<form>` 还原成可渲染的表单模型。
 */
import { parseHTML } from 'linkedom';
import type { HtmlForm } from './types';
import { FormBuilder, type FormRoot } from './formBuilder';

export { appendSpan, normalizeSpans, spansText } from './spans';

/** 解析表单 HTML；存在 `<form>` 时忽略其外部内容 */
export function parseAskForm(html: string): HtmlForm {
	const parsed = parseHTML(html);
	const document = parsed.document;
	const form = document.querySelector('form') ?? document;
	return new FormBuilder(form as unknown as FormRoot).build();
}
