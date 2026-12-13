// info 页面内对话框读取：识别当前展示的模态、ARIA dialog 与已打开的 <dialog>
// info 原生 alert/confirm/prompt 由 pageDialogQueue 队列接管；本模块负责页面内 DOM 弹窗

import type { Page } from 'playwright-core';

/** 一个当前展示的页面内对话框 */
export interface PageDialog {
  /** 对话框元素在该文档内唯一的 CSS 选择器 */
  selector: string;
  /** 可见文本（折叠空白，最多 1000 字符） */
  text: string;
  /** 对话框内可见按钮文案（文档顺序） */
  buttons: string[];
  /** 承载它的同源 frame 地址；主帧缺省 */
  frame?: string;
}

/** 页内脚本：主文档与同源 frame 中当前展示、且最外层的对话框 */
const SHOWN_DIALOGS_SOURCE = `(() => {
	const SHOWN = '[role="dialog"], [role="alertdialog"], [aria-modal="true"], .modal.in, .modal.show, dialog[open]';
	const BUTTONS = 'button, [role="button"], input[type="button"], input[type="submit"], input[type="reset"], a.btn';
	const counter = Symbol.for("yuna.pageDialogCounter");
	const tag = Symbol.for("yuna.pageDialogId");
	if (!window[counter]) Object.defineProperty(window, counter, { value: { next: 0, origin: String(performance.timeOrigin) } });
	const ids = window[counter];
	const flat = (text, max) => {
		const collapsed = String(text ?? "").replace(/\\s+/g, " ").trim();
		return collapsed.length > max ? collapsed.slice(0, max - 1) + "\\u2026" : collapsed;
	};
	const shown = element => {
		const visible = element.checkVisibility
			? element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
			: element.getClientRects().length > 0;
		if (!visible) return false;
		const rect = element.getBoundingClientRect();
		return rect.width >= 1 && rect.height >= 1;
	};
	const unique = (doc, selector) => {
		try {
			return doc.querySelectorAll(selector).length === 1;
		} catch {
			return false;
		}
	};
	const selectorOf = (element, doc) => {
		const byId = element.id ? "#" + CSS.escape(element.id) : "";
		if (byId && unique(doc, byId)) return byId;
		const role = element.getAttribute("role");
		const own =
			element.localName +
			Array.from(element.classList).slice(0, 3).map(name => "." + CSS.escape(name)).join("") +
			(role ? "[role=" + JSON.stringify(role) + "]" : "");
		if (unique(doc, own)) return own;
		const parts = [];
		for (let node = element; node.parentElement; node = node.parentElement) {
			const nodeId = node.id ? "#" + CSS.escape(node.id) : "";
			if (nodeId && unique(doc, nodeId)) {
				parts.unshift(nodeId);
				break;
			}
			const same = Array.from(node.parentElement.children).filter(child => child.localName === node.localName);
			parts.unshift(same.length > 1 ? node.localName + ":nth-of-type(" + (same.indexOf(node) + 1) + ")" : node.localName);
		}
		return parts.join(" > ");
	};
	const found = [];
	const visit = (doc, frame, depth) => {
		for (const element of doc.querySelectorAll(SHOWN)) {
			if (!shown(element)) continue;
			const outer = element.parentElement?.closest(SHOWN);
			if (outer && shown(outer)) continue;
			if (!element[tag]) Object.defineProperty(element, tag, { value: ids.origin + ":" + ids.next++ });
			const id = element[tag];
			const buttons = [];
			for (const button of element.querySelectorAll(BUTTONS)) {
				if (!shown(button)) continue;
				const label = flat(button.innerText || button.value || button.getAttribute("aria-label") || button.title, 60);
				if (label && !buttons.includes(label)) buttons.push(label);
				if (buttons.length >= 10) break;
			}
			const dialog = { id, selector: selectorOf(element, doc), text: flat(element.innerText, 1000), buttons };
			if (frame) dialog.frame = frame;
			found.push(dialog);
		}
		if (depth >= 3) return;
		for (const child of doc.querySelectorAll("iframe, frame")) {
			let inner = null;
			try {
				inner = child.contentDocument;
			} catch {}
			if (inner && shown(child)) visit(inner, inner.location.href, depth + 1);
		}
	};
	visit(document, undefined, 0);
	return found;
})()`;

/** 读取当前展示对话框的表达式（不含内部 id） */
export const PAGE_DIALOGS_EXPRESSION = `${SHOWN_DIALOGS_SOURCE}.map(({ id, ...dialog }) => dialog)`;

/** 读取页面当前展示的页面内对话框（主帧与同源 frame） */
export async function listPageDialogs(page: Page): Promise<PageDialog[]> {
  const value = await page.evaluate(PAGE_DIALOGS_EXPRESSION);
  return Array.isArray(value) ? (value as PageDialog[]) : [];
}

/** 为页面内对话框生成提示文案：内容、位置与可用按钮 */
export function pageDialogNotice(dialog: PageDialog): string {
  const text = dialog.text.length > 200 ? `${dialog.text.slice(0, 199)}…` : dialog.text;
  const where = dialog.frame ? `${dialog.selector} in frame ${dialog.frame}` : dialog.selector;
  const buttons = dialog.buttons.length > 0 ? `; buttons: ${dialog.buttons.join(', ')}` : '';
  return text
    ? `the page opened a dialog: "${text}" (${where}${buttons})`
    : `the page opened a dialog with no text (${where}${buttons})`;
}
