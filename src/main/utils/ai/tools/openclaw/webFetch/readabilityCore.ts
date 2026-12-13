/**
 * 只返回 Readability 结果，不做内置回退，供 reader 回退链观测每一级
 */
import { sanitizeHtml, stripInvisibleUnicode } from '../utils/webFetchVisibility';
import { type ExtractMode } from '../utils/webFetchUtils';
import { htmlToMarkdownFidelity } from './htmlMarkdownFidelity';

// 允许进入 Readability 的 HTML 体积上限
const READABILITY_MAX_HTML_CHARS = 1_000_000;

// 惰性加载解析依赖
let depsPromise:
  | Promise<{
      Readability: typeof import('@mozilla/readability').Readability;
      parseHTML: typeof import('linkedom').parseHTML;
    }>
  | undefined;

// 加载 Readability 与 DOM 解析器
async function loadDeps(): Promise<{
  Readability: typeof import('@mozilla/readability').Readability;
  parseHTML: typeof import('linkedom').parseHTML;
}> {
  if (!depsPromise) {
    depsPromise = Promise.all([import('@mozilla/readability'), import('linkedom')]).then(
      ([readability, linkedom]) => ({
        Readability: readability.Readability,
        parseHTML: linkedom.parseHTML,
      }),
    );
  }
  try {
    return await depsPromise;
  } catch (error) {
    depsPromise = undefined;
    throw error;
  }
}

// 合并空白
function normalizeWhitespace(value: string): string {
  return value.replace(/\r/g, '').replace(/\s+/g, ' ').trim();
}

// 仅执行 Readability 提取
export async function extractReadabilityOnly(params: {
  html: string;
  url: string;
  extractMode: ExtractMode;
}): Promise<{ text: string; title?: string } | null> {
  const cleanHtml = await sanitizeHtml(params.html);
  if (cleanHtml.length > READABILITY_MAX_HTML_CHARS) {
    return null;
  }
  try {
    const { Readability, parseHTML } = await loadDeps();
    const { document } = parseHTML(cleanHtml);
    try {
      (document as unknown as { baseURI?: string }).baseURI = params.url;
    } catch {
      // 相对链接基准地址设置失败不影响正文
    }
    const reader = new Readability(document as unknown as Document, { charThreshold: 0 });
    const parsed = reader.parse();
    if (!parsed?.content) {
      return null;
    }
    const title = parsed.title || undefined;
    if (params.extractMode === 'text') {
      const text = stripInvisibleUnicode(normalizeWhitespace(parsed.textContent ?? ''));
      return text ? { text, title } : null;
    }
    const rendered = await htmlToMarkdownFidelity(parsed.content);
    const text = stripInvisibleUnicode(rendered.text);
    return text.trim() ? { text, title: title ?? rendered.title } : null;
  } catch {
    return null;
  }
}
