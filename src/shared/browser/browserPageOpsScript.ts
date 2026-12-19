// info 浏览器页面操作脚本（渲染层 webview 与主进程 WebContentsView 同口径共用）
// info 该模块只产出注入页面的纯 JS 字符串，不依赖 electron/react，两套宿主可直接执行

/** 读页文本默认上限 */
export const BROWSER_READ_DEFAULT_MAX_CHARS = 12_000;

/** 读页文本下限（防止模型传入 0 导致空结果） */
export const BROWSER_READ_MIN_CHARS = 500;

/** 读页文本上限（防止整站点文本灌入上下文） */
export const BROWSER_READ_MAX_CHARS = 50_000;

/** 读页 HTML 片段上限（与文本上限独立，避免超长 dom 撑爆回执） */
export const BROWSER_READ_HTML_MAX_CHARS = 30_000;

/** 等待选择器默认超时 */
export const BROWSER_WAIT_DEFAULT_TIMEOUT_MS = 20_000;

/** 等待选择器最小超时 */
export const BROWSER_WAIT_MIN_TIMEOUT_MS = 500;

/** 等待选择器最大超时 */
export const BROWSER_WAIT_MAX_TIMEOUT_MS = 60_000;

/** 规范化读页文本：压缩空白、去软换行、按上限截断 */
export function normalizeBrowserExtractedText(
  raw: string,
  maxChars: number,
): string {
  const compact = String(raw ?? '')
    .replace(/\r/g, '')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
  return compact.length > maxChars
    ? `${compact.slice(0, maxChars)}\n\n... (truncated)`
    : compact;
}

/** 收敛读页 maxChars 到合法区间 */
export function clampBrowserReadMaxChars(value?: number): number {
  return Math.min(
    Math.max(
      BROWSER_READ_MIN_CHARS,
      Math.floor(value ?? BROWSER_READ_DEFAULT_MAX_CHARS),
    ),
    BROWSER_READ_MAX_CHARS,
  );
}

/** 收敛等待超时到合法区间 */
export function clampBrowserWaitTimeout(value?: number): number {
  return Math.min(
    Math.max(
      BROWSER_WAIT_MIN_TIMEOUT_MS,
      Math.floor(value ?? BROWSER_WAIT_DEFAULT_TIMEOUT_MS),
    ),
    BROWSER_WAIT_MAX_TIMEOUT_MS,
  );
}

/** 读页脚本参数 */
export interface BrowserReadPageScriptOptions {
  /** CSS 选择器（缺省读整页正文） */
  selector?: string;
  /** 是否附带匹配元素 outerHTML */
  includeHtml?: boolean;
  /** 文本上限（已收敛） */
  maxChars: number;
}

/** 构建读页脚本：正文文本 + 标题/语言/描述/标题层级/链接 + 可选 HTML */
export function buildBrowserReadPageScript(
  options: BrowserReadPageScriptOptions,
): string {
  const args = JSON.stringify({
    selector: options.selector ?? '',
    includeHtml: options.includeHtml === true,
    maxChars: options.maxChars,
  });
  return `
				(() => {
					const args = ${args};
					const root = args.selector ? document.querySelector(args.selector) : (document.body || document.documentElement);
					if (!root) {
						return {
							ok: false,
							error: args.selector ? 'Selector did not match any element.' : 'Page body is unavailable.',
						};
					}
					const rawText = String(root.innerText || root.textContent || '');
					const htmlText = args.includeHtml
						? String(root.outerHTML || root.innerHTML || '').slice(0, Math.min(args.maxChars, ${BROWSER_READ_HTML_MAX_CHARS}))
						: '';
					const headings = Array.from(document.querySelectorAll('h1, h2, h3'))
						.map((el) => String(el.textContent || '').trim())
						.filter(Boolean)
						.slice(0, 20);
					const links = Array.from(root.querySelectorAll('a[href]'))
						.map((el) => ({
							text: String(el.textContent || '').trim(),
							href: String(el.getAttribute('href') || '').trim(),
						}))
						.filter((item) => item.href)
						.slice(0, 20);
					const metaDescription = document.querySelector('meta[name="description"]')?.getAttribute('content') || '';
					return {
						ok: true,
						url: location.href,
						title: document.title || '',
						lang: document.documentElement?.lang || '',
						selector: args.selector || null,
						metaDescription: metaDescription || '',
						text: rawText,
						totalTextLength: rawText.length,
						headings,
						links,
						html: htmlText || undefined,
					};
				})()
			`;
}

/** 点击/填值前置脚本参数 */
export interface BrowserSelectorScriptOptions {
  /** CSS 选择器 */
  selector: string;
}

/** 构建点击脚本：滚动到视口 + 聚焦 + 真实 click，回传点击点与前后 url/标题 */
export function buildBrowserClickScript(
  options: BrowserSelectorScriptOptions,
): string {
  const args = JSON.stringify({ selector: options.selector });
  return `
				(() => {
					const args = ${args};
					const target = document.querySelector(args.selector);
					if (!target || !(target instanceof HTMLElement)) {
						return { ok: false, error: 'Element no longer present.' };
					}
					target.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
					target.focus?.();
					const rect = target.getBoundingClientRect();
					const cx = Math.round(rect.left + rect.width / 2);
					const cy = Math.round(rect.top + rect.height / 2);
					const beforeUrl = location.href;
					const beforeTitle = document.title || '';
					if (typeof target.click === 'function') {
						target.click();
					} else {
						target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
					}
					return {
						ok: true,
						selector: args.selector,
						tagName: target.tagName.toLowerCase(),
						text: String(target.innerText || target.textContent || '').trim().slice(0, 500),
						href: target instanceof HTMLAnchorElement ? target.href : '',
						x: cx,
						y: cy,
						urlBefore: beforeUrl,
						titleBefore: beforeTitle,
						urlAfter: location.href,
						titleAfter: document.title || '',
					};
				})()
			`;
}

/** 填值脚本参数 */
export interface BrowserInputScriptOptions {
  /** CSS 选择器 */
  selector: string;
  /** 待写入文本 */
  text: string;
  /** 写入后是否回车提交 */
  pressEnter?: boolean;
}

/** 构建填值脚本：原生 setter 写值 + input/change 事件 + 可选回车提交 */
export function buildBrowserInputScript(
  options: BrowserInputScriptOptions,
): string {
  const args = JSON.stringify({
    selector: options.selector,
    text: options.text,
    pressEnter: options.pressEnter === true,
  });
  return `
				(() => {
					const args = ${args};
					const target = document.querySelector(args.selector);
					if (!target) {
						return { ok: false, error: 'Selector did not match any element.' };
					}
					if (!(target instanceof HTMLElement)) {
						return { ok: false, error: 'Matched node is not an HTMLElement.' };
					}
					const dispatchInput = (el) => {
						el.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
						el.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));
					};
					const setNativeValue = (el, value) => {
						const proto =
							el instanceof HTMLTextAreaElement
								? HTMLTextAreaElement.prototype
								: el instanceof HTMLInputElement
									? HTMLInputElement.prototype
									: el instanceof HTMLSelectElement
										? HTMLSelectElement.prototype
										: null;
						const descriptor = proto ? Object.getOwnPropertyDescriptor(proto, 'value') : null;
						if (descriptor?.set) {
							descriptor.set.call(el, value);
						} else {
							el.value = value;
						}
					};
					const cursor = window.__yunaAiCursor;
					target.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
					target.focus?.();
					let mode = 'unknown';
					const isFormControl =
						target instanceof HTMLInputElement ||
						target instanceof HTMLTextAreaElement ||
						target instanceof HTMLSelectElement;
					const useEditable = !isFormControl && target.isContentEditable;
					mode = isFormControl
						? target instanceof HTMLTextAreaElement
							? 'textarea'
							: target instanceof HTMLSelectElement
								? 'select'
								: 'input'
						: useEditable
							? 'contenteditable'
							: 'value' in target
								? 'value-property'
								: 'textContent';
					if (isFormControl) {
						setNativeValue(target, args.text);
						dispatchInput(target);
					} else if (useEditable) {
						target.textContent = args.text;
						dispatchInput(target);
					} else if ('value' in target) {
						try { target.value = args.text; dispatchInput(target); }
						catch { target.textContent = args.text; dispatchInput(target); }
					} else {
						target.textContent = args.text;
						dispatchInput(target);
					}
					try {
						if (cursor && typeof cursor.key === 'function' && args.text.length > 0) {
							const stagger = args.text.length > 60 ? 35 : 70;
							for (let i = 0; i < args.text.length; i++) {
								const ch = args.text.charAt(i);
								setTimeout(() => { try { cursor.key(ch); } catch { /* */ } }, i * stagger);
							}
						}
					} catch { /* decorative */ }
					if (args.pressEnter) {
						const keyboardInit = {
							key: 'Enter',
							code: 'Enter',
							keyCode: 13,
							which: 13,
							bubbles: true,
							cancelable: true,
						};
						try {
							if (cursor && typeof cursor.key === 'function') {
								const enterDelay = args.text.length * (args.text.length > 60 ? 35 : 70);
								setTimeout(() => { try { cursor.key('Enter'); } catch { /* */ } }, enterDelay);
							}
						} catch { /* decorative */ }
						target.dispatchEvent(new KeyboardEvent('keydown', keyboardInit));
						target.dispatchEvent(new KeyboardEvent('keypress', keyboardInit));
						target.dispatchEvent(new KeyboardEvent('keyup', keyboardInit));
						const form = target.closest('form');
						if (form instanceof HTMLFormElement) {
							if (typeof form.requestSubmit === 'function') {
								form.requestSubmit();
							} else {
								form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
							}
						}
					}
					const value =
						target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement
							? target.value
							: target.isContentEditable
								? String(target.textContent || '')
								: 'value' in target
									? String(target.value ?? '')
									: String(target.textContent || '');
					return {
						ok: true,
						selector: args.selector,
						mode,
						tagName: target.tagName.toLowerCase(),
						value,
						pressEnter: args.pressEnter,
						url: location.href,
						title: document.title || '',
					};
				})()
			`;
}

/** 等待选择器脚本参数 */
export interface BrowserWaitForSelectorScriptOptions {
  /** CSS 选择器 */
  selector: string;
  /** 是否要求元素可见 */
  visible?: boolean;
  /** 超时毫秒（已收敛） */
  timeoutMs: number;
}

/** 构建等待选择器脚本：MutationObserver 轮询至命中或超时 */
export function buildBrowserWaitForSelectorScript(
  options: BrowserWaitForSelectorScriptOptions,
): string {
  const args = JSON.stringify({
    selector: options.selector,
    visible: options.visible === true,
    timeoutMs: options.timeoutMs,
  });
  return `
				(() => {
					const args = ${args};
					const root = document.documentElement || document.body;
					if (!root) {
						return Promise.resolve({
							ok: false,
							error: 'Document root is unavailable.',
						});
					}
					const isVisible = (el) => {
						if (!(el instanceof HTMLElement)) {
							return false;
						}
						const style = window.getComputedStyle(el);
						if (!style || style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
							return false;
						}
						const rect = el.getBoundingClientRect();
						return rect.width > 0 && rect.height > 0;
					};
					const snapshot = (el) => {
						const rect = el instanceof HTMLElement ? el.getBoundingClientRect() : { width: 0, height: 0 };
						return {
							ok: true,
							selector: args.selector,
							tagName: el instanceof Element ? el.tagName.toLowerCase() : '',
							text: el instanceof Element ? String(el.innerText || el.textContent || '').trim().slice(0, 500) : '',
							visible: isVisible(el),
							url: location.href,
							title: document.title || '',
							width: Math.round(rect.width || 0),
							height: Math.round(rect.height || 0),
						};
					};
					const findMatch = () => {
						const el = document.querySelector(args.selector);
						if (!el) {
							return null;
						}
						if (args.visible && !isVisible(el)) {
							return null;
						}
						return el;
					};
					const immediate = findMatch();
					if (immediate) {
						return Promise.resolve(snapshot(immediate));
					}
					return new Promise((resolve) => {
						const observer = new MutationObserver(() => {
							const match = findMatch();
							if (!match) {
								return;
							}
							cleanup();
							resolve(snapshot(match));
						});
						const cleanup = () => {
							window.clearTimeout(timer);
							observer.disconnect();
						};
						const timer = window.setTimeout(() => {
							cleanup();
							resolve({
								ok: false,
								error: args.visible
									? 'Timed out waiting for a visible element matching the selector.'
									: 'Timed out waiting for an element matching the selector.',
							});
						}, args.timeoutMs);
						observer.observe(root, {
							childList: true,
							subtree: true,
							attributes: true,
							attributeFilter: ['class', 'style', 'hidden', 'aria-hidden'],
						});
					});
				})()
			`;
}

/** 悬停脚本参数 */
export interface BrowserHoverScriptOptions {
  /** CSS 选择器 */
  selector: string;
}

/** 构建悬停脚本：滚动到视口并派发 mouseover/mouseenter/mousemove */
export function buildBrowserHoverScript(
  options: BrowserHoverScriptOptions,
): string {
  const args = JSON.stringify({ selector: options.selector });
  return `
				(() => {
					const args = ${args};
					const target = document.querySelector(args.selector);
					if (!target) {
						return { ok: false, error: 'Selector did not match any element.' };
					}
					if (!(target instanceof HTMLElement)) {
						return { ok: false, error: 'Matched node is not an HTMLElement.' };
					}
					target.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
					const rect = target.getBoundingClientRect();
					const cx = Math.round(rect.left + rect.width / 2);
					const cy = Math.round(rect.top + rect.height / 2);
					const init = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy };
					target.dispatchEvent(new MouseEvent('mouseover', init));
					target.dispatchEvent(new MouseEvent('mouseenter', { ...init, bubbles: false }));
					target.dispatchEvent(new MouseEvent('mousemove', init));
					return {
						ok: true,
						selector: args.selector,
						tagName: target.tagName.toLowerCase(),
						text: String(target.innerText || target.textContent || '').trim().slice(0, 500),
						x: cx,
						y: cy,
						url: location.href,
						title: document.title || '',
					};
				})()
			`;
}

/** 滚动脚本参数 */
export interface BrowserScrollScriptOptions {
  /** 纵向滚动距离（正数向下） */
  deltaY?: number;
  /** 横向滚动距离（正数向右） */
  deltaX?: number;
  /** 目标容器选择器（缺省滚 window） */
  selector?: string;
  /** 目标元素滚入视口（提供时优先于增量滚动） */
  alignToSelector?: string;
}

/** 构建滚动脚本：容器增量滚动或元素滚动定位 */
export function buildBrowserScrollScript(
  options: BrowserScrollScriptOptions,
): string {
  const args = JSON.stringify({
    deltaY: Math.round(options.deltaY ?? 0),
    deltaX: Math.round(options.deltaX ?? 0),
    selector: options.selector ?? '',
    alignToSelector: options.alignToSelector ?? '',
  });
  return `
				(() => {
					const args = ${args};
					const readPosition = (el) => ({
						x: Math.round(el === window ? window.scrollX : el.scrollLeft),
						y: Math.round(el === window ? window.scrollY : el.scrollTop),
					});
					if (args.alignToSelector) {
						const target = document.querySelector(args.alignToSelector);
						if (!target) {
							return { ok: false, error: 'Selector did not match any element.' };
						}
						target.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
						const rect = target.getBoundingClientRect();
						return {
							ok: true,
							mode: 'align',
							selector: args.alignToSelector,
							x: Math.round(window.scrollX),
							y: Math.round(window.scrollY),
							rectTop: Math.round(rect.top),
							rectLeft: Math.round(rect.left),
							url: location.href,
							title: document.title || '',
						};
					}
					let container = window;
					if (args.selector) {
						const el = document.querySelector(args.selector);
						if (!el) {
							return { ok: false, error: 'Selector did not match any element.' };
						}
						container = el;
					}
					const before = readPosition(container);
					if (container === window) {
						window.scrollBy({ top: args.deltaY, left: args.deltaX, behavior: 'instant' });
					} else {
						container.scrollBy({ top: args.deltaY, left: args.deltaX, behavior: 'instant' });
					}
					const after = readPosition(container);
					return {
						ok: true,
						mode: 'delta',
						selector: args.selector || null,
						before,
						after,
						movedY: after.y - before.y,
						movedX: after.x - before.x,
						url: location.href,
						title: document.title || '',
					};
				})()
			`;
}

/** 选择下拉项脚本参数 */
export interface BrowserSelectOptionScriptOptions {
  /** select 元素选择器 */
  selector: string;
  /** 目标选项（按 value / label / 文本精确匹配，其次包含匹配） */
  value: string;
}

/** 构建选择下拉项脚本：按 value/label/文本匹配并派发 input/change */
export function buildBrowserSelectOptionScript(
  options: BrowserSelectOptionScriptOptions,
): string {
  const args = JSON.stringify({
    selector: options.selector,
    value: options.value,
  });
  return `
				(() => {
					const args = ${args};
					const target = document.querySelector(args.selector);
					if (!target) {
						return { ok: false, error: 'Selector did not match any element.' };
					}
					if (!(target instanceof HTMLSelectElement)) {
						return { ok: false, error: 'Matched node is not a select element.' };
					}
					const wanted = String(args.value ?? '');
					const optionsList = Array.from(target.options);
					const normalize = (raw) => String(raw ?? '').trim();
					const exact = optionsList.find(
						(opt) =>
							normalize(opt.value) === wanted ||
							normalize(opt.label) === wanted ||
							normalize(opt.text) === wanted,
					);
					const fuzzy = exact ?? optionsList.find(
						(opt) =>
							normalize(opt.label).includes(wanted) ||
							normalize(opt.text).includes(wanted),
					);
					if (!fuzzy) {
						return { ok: false, error: 'No option matched the requested value.' };
					}
					target.focus?.();
					const descriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
					if (descriptor?.set) {
						descriptor.set.call(target, fuzzy.value);
					} else {
						target.value = fuzzy.value;
					}
					target.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
					target.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));
					return {
						ok: true,
						selector: args.selector,
						value: target.value,
						label: String(fuzzy.label ?? ''),
						text: String(fuzzy.text ?? '').trim(),
						selectedIndex: target.selectedIndex,
						url: location.href,
						title: document.title || '',
					};
				})()
			`;
}

/** 按键脚本参数 */
export interface BrowserPressKeyScriptOptions {
  /** 触发目标选择器（缺省为当前焦点元素/body） */
  selector?: string;
  /** 按键名（如 Enter/Escape/Tab/ArrowDown） */
  key: string;
  /** 组合键修饰符 */
  modifiers?: string[];
}

/** 构建按键脚本：向目标派发 keydown/keypress/keyup */
export function buildBrowserPressKeyScript(
  options: BrowserPressKeyScriptOptions,
): string {
  const args = JSON.stringify({
    selector: options.selector ?? '',
    key: options.key,
    modifiers: options.modifiers ?? [],
  });
  return `
				(() => {
					const args = ${args};
					const target = args.selector
						? document.querySelector(args.selector)
						: (document.activeElement || document.body);
					if (!target) {
						return { ok: false, error: 'Selector did not match any element.' };
					}
					if (!(target instanceof HTMLElement)) {
						return { ok: false, error: 'Matched node is not an HTMLElement.' };
					}
					const key = String(args.key || '');
					if (!key) {
						return { ok: false, error: 'Missing key.' };
					}
					const upper = key.length === 1 ? key.toUpperCase() : key;
					const code = key.length === 1 ? 'Key' + upper : key;
					const keyCode = key.length === 1 ? upper.charCodeAt(0) : 0;
					const init = {
						key,
						code,
						keyCode,
						which: keyCode,
						bubbles: true,
						cancelable: true,
						ctrlKey: args.modifiers.includes('Control'),
						shiftKey: args.modifiers.includes('Shift'),
						altKey: args.modifiers.includes('Alt'),
						metaKey: args.modifiers.includes('Meta'),
					};
					target.focus?.();
					const notPrevented = target.dispatchEvent(new KeyboardEvent('keydown', init));
					target.dispatchEvent(new KeyboardEvent('keypress', init));
					target.dispatchEvent(new KeyboardEvent('keyup', init));
					return {
						ok: true,
						selector: args.selector || null,
						key,
						code,
						defaultPrevented: !notPrevented,
						tagName: target.tagName.toLowerCase(),
						url: location.href,
						title: document.title || '',
					};
				})()
			`;
}

/** 拖拽脚本参数 */
export interface BrowserDragScriptOptions {
  /** 拖拽源选择器 */
  selector: string;
  /** 拖拽目标选择器 */
  targetSelector?: string;
  /** 拖拽终点坐标（目标选择器缺省时使用） */
  toX?: number;
  toY?: number;
}

/** 构建拖拽脚本：HTML5 drag 事件 + 指针事件序列（兼容两类实现） */
export function buildBrowserDragScript(
  options: BrowserDragScriptOptions,
): string {
  const args = JSON.stringify({
    selector: options.selector,
    targetSelector: options.targetSelector ?? '',
    toX: Math.round(options.toX ?? 0),
    toY: Math.round(options.toY ?? 0),
  });
  return `
				(() => {
					const args = ${args};
					const source = document.querySelector(args.selector);
					if (!source) {
						return { ok: false, error: 'Selector did not match any element.' };
					}
					if (!(source instanceof HTMLElement)) {
						return { ok: false, error: 'Matched node is not an HTMLElement.' };
					}
					source.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
					const fromRect = source.getBoundingClientRect();
					const fromX = Math.round(fromRect.left + fromRect.width / 2);
					const fromY = Math.round(fromRect.top + fromRect.height / 2);
					let toX = args.toX;
					let toY = args.toY;
					let target = null;
					if (args.targetSelector) {
						target = document.querySelector(args.targetSelector);
						if (!target) {
							return { ok: false, error: 'Target selector did not match any element.' };
						}
						if (target instanceof HTMLElement) {
							target.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
						}
						const targetRect = target.getBoundingClientRect();
						toX = Math.round(targetRect.left + targetRect.width / 2);
						toY = Math.round(targetRect.top + targetRect.height / 2);
					}
					const dataTransfer = typeof DataTransfer === 'function' ? new DataTransfer() : null;
					const dragInit = { bubbles: true, cancelable: true, view: window, dataTransfer };
					source.dispatchEvent(new DragEvent('dragstart', dragInit));
					source.dispatchEvent(new DragEvent('drag', dragInit));
					const overTarget = target instanceof HTMLElement ? target : document.elementFromPoint(toX, toY);
					if (overTarget) {
						overTarget.dispatchEvent(new DragEvent('dragenter', dragInit));
						overTarget.dispatchEvent(new DragEvent('dragover', dragInit));
					}
					if (typeof source.dispatchEvent === 'function') {
						source.dispatchEvent(new DragEvent('dragend', dragInit));
					}
					if (target instanceof HTMLElement) {
						target.dispatchEvent(new DragEvent('drop', dragInit));
					} else if (overTarget) {
						overTarget.dispatchEvent(new DragEvent('drop', dragInit));
					}
					const pointerInit = (x, y) => ({
						bubbles: true,
						cancelable: true,
						view: window,
						clientX: x,
						clientY: y,
						button: 0,
					});
					try {
						const PointerCtor = window.PointerEvent;
						if (typeof PointerCtor === 'function') {
							source.dispatchEvent(new PointerCtor('pointerdown', pointerInit(fromX, fromY)));
							const mover = target instanceof HTMLElement ? target : overTarget;
							if (mover) {
								mover.dispatchEvent(new PointerCtor('pointermove', pointerInit(toX, toY)));
								mover.dispatchEvent(new PointerCtor('pointerup', pointerInit(toX, toY)));
							}
						}
					} catch { /* pointer events 不可用时仅保留 drag 事件 */ }
					return {
						ok: true,
						selector: args.selector,
						targetSelector: args.targetSelector || null,
						from: { x: fromX, y: fromY },
						to: { x: toX, y: toY },
						url: location.href,
						title: document.title || '',
					};
				})()
			`;
}
