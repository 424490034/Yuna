/**
 * 渲染层 ask 表单解析：用浏览器原生 DOMParser 还原历史工具调用参数里的 HTML 表单。
 */
import { FormBuilder, type FormRoot } from '../../../../../../../shared/ide/askForm/formBuilder';
import type { HtmlForm } from '../../../../../../../shared/ide/askForm/types';

/** 解析 ask 工具参数里的表单 HTML；空串或解析失败时返回 null */
export function parseAskFormHtml(html: string): HtmlForm | null {
	if (!html.trim()) {
		return null;
	}
	try {
		const document = new DOMParser().parseFromString(html, 'text/html');
		const root = document.querySelector('form') ?? document;
		return new FormBuilder(root as unknown as FormRoot).build();
	} catch {
		return null;
	}
}
