/**
 * 代码块还原：保留高亮源码文本与语言标注，剔除行号槽、工具栏等装饰
 */

/** 行号/工具栏等非源码装饰元素类名 */
const DECORATION_RE =
  /(^|\s)(lineno|linenos|line-numbers|line-number|gutter|copy|toolbar|code-toolbar|highlight-actions|clipboard)(\s|$)/i;

/** 代码块标签 */
const CODE_BLOCK_TAGS = new Set(['pre', 'xmp', 'listing', 'plaintext']);

/** 取元素本地标签名 */
function localName(el: Element): string {
  const raw = el.tagName.toLowerCase();
  const at = raw.indexOf(':');
  return at >= 0 ? raw.slice(at + 1) : raw;
}

/** 判断是否为源文件代码块标签 */
export function isCodeBlockElement(el: Element): boolean {
  return CODE_BLOCK_TAGS.has(localName(el));
}

/** 是否为装饰元素（行号、复制按钮、隐藏内容） */
function isDecoration(el: Element): boolean {
  const className = el.getAttribute('class') ?? '';
  if (DECORATION_RE.test(className)) return true;
  return el.getAttribute('aria-hidden') === 'true';
}

/** 递归收集源码文本，跳过装饰元素 */
function collectCode(el: Element, out: string[]): void {
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === 3) {
      out.push(node.nodeValue ?? '');
      continue;
    }
    if (node.nodeType !== 1) continue;
    const child = node as Element;
    const name = localName(child);
    if (name === 'script' || name === 'style') continue;
    if (isDecoration(child)) continue;
    collectCode(child, out);
  }
}

/** 从类名或数据属性推导语言 */
function detectLanguage(elements: Array<Element | null>): string | undefined {
  for (const el of elements) {
    if (!el) continue;
    const className = el.getAttribute('class') ?? '';
    const classMatch = /(?:language|lang|highlight)-([a-z0-9+#._-]+)/i.exec(className);
    if (classMatch) return classMatch[1].toLowerCase();
    const dataLang = el.getAttribute('data-lang') ?? el.getAttribute('data-language');
    if (dataLang && dataLang.trim()) return dataLang.trim().toLowerCase();
  }
  return undefined;
}

/** 将代码块元素渲染为围栏代码块 */
export function codeBlockToMarkdown(pre: Element): string | null {
  const codeChild = pre.querySelector('code');
  const source = codeChild ?? pre;
  const parts: string[] = [];
  collectCode(source, parts);
  const code = parts.join('').replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  if (!code.trim()) {
    return null;
  }
  const language = detectLanguage([pre, codeChild, pre.parentElement]);
  return `\`\`\`${language ?? ''}\n${code}\n\`\`\``;
}
