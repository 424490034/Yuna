/**
 * 保真 Markdown 渲染：先把公式/表格/代码块替换为占位符并生成对应 Markdown，
 * 再交由通用标签清洗处理其余内容，最后回填块，避免视觉渲染副本重复
 */
import { htmlToMarkdown } from '../utils/webFetchUtils';
import { looksLikeFormula, recoverFormula } from './mathSourceCore';
import { tableToMarkdown } from './tableSourceCore';
import { codeBlockToMarkdown, isCodeBlockElement } from './codeSourceCore';

/** 占位符前后缀（私有区字符，正文极少出现且不被通用清洗移除） */
const TOKEN_PREFIX = '\uE000';
const TOKEN_SUFFIX = '\uE001';

/** 回填用块 */
interface RenderedBlock {
  /** 块 Markdown */
  text: string;
  /** 回填时是否需要独立成段 */
  pad: boolean;
}

/** 忽略的标签 */
const SKIPPED_TAGS = new Set(['script', 'style', 'noscript', 'template', 'head']);

/** 取元素本地标签名 */
function localName(el: Element): string {
  const raw = el.tagName.toLowerCase();
  const at = raw.indexOf(':');
  return at >= 0 ? raw.slice(at + 1) : raw;
}

/** 提取页面标题 */
function extractTitle(html: string): string | undefined {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!match) return undefined;
  const title = match[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  return title || undefined;
}

/** 渲染单个块元素；非目标返回 null */
function renderBlock(el: Element): RenderedBlock | null {
  // 公式优先，MathJax 源码常位于 script 中，需在通用忽略前识别
  if (looksLikeFormula(el)) {
    const formula = recoverFormula(el);
    if (!formula) return null;
    return formula.display
      ? { text: `$$\n${formula.tex}\n$$`, pad: true }
      : { text: `$${formula.tex}$`, pad: false };
  }
  if (SKIPPED_TAGS.has(localName(el))) return null;
  if (localName(el) === 'table') {
    const markdown = tableToMarkdown(el);
    return markdown ? { text: markdown, pad: true } : null;
  }
  if (isCodeBlockElement(el)) {
    const markdown = codeBlockToMarkdown(el);
    return markdown ? { text: markdown, pad: true } : null;
  }
  return null;
}

/** 回填块占位符并规整空行 */
function restoreBlocks(text: string, blocks: RenderedBlock[]): string {
  const pattern = new RegExp(`${TOKEN_PREFIX}(\\d+)${TOKEN_SUFFIX}`, 'g');
  const filled = text.replace(pattern, (_match, id: string) => {
    const block = blocks[Number(id)];
    if (!block) return '';
    return block.pad ? `\n\n${block.text}\n\n` : block.text;
  });
  return filled.replace(/\n{3,}/g, '\n\n').trim();
}

/** 保真渲染 HTML 为 Markdown */
export async function htmlToMarkdownFidelity(
  html: string,
): Promise<{ text: string; title?: string }> {
  const title = extractTitle(html);
  let document: Document;
  try {
    const { parseHTML } = await import('linkedom');
    ({ document } = parseHTML(html) as unknown as { document: Document });
  } catch {
    return htmlToMarkdown(html);
  }
  const body = document.body ?? document.documentElement;
  if (!body) {
    return htmlToMarkdown(html);
  }
  const targets: Element[] = [];
  const blocks: RenderedBlock[] = [];
  for (const el of Array.from(body.querySelectorAll('*'))) {
    if (targets.some((target) => target.contains(el))) continue;
    const block = renderBlock(el);
    if (block) {
      targets.push(el);
      blocks.push(block);
    }
  }
  targets.forEach((el, index) => {
    if (!el.parentNode) return;
    const token = document.createTextNode(`${TOKEN_PREFIX}${index}${TOKEN_SUFFIX}`);
    el.parentNode.replaceChild(token, el);
  });
  const rendered = htmlToMarkdown(body.innerHTML);
  return { text: restoreBlocks(rendered.text, blocks), title: title ?? rendered.title };
}
