// info HTML 转换工具
// info 纯文本:linkedom 解析去标签;markdown:readability 提取正文 + turndown 转换

import { parseHTML } from 'linkedom';
import { Readability } from '@mozilla/readability';
import TurndownService from 'turndown';
import { aiLogger } from '../../../../logger';

// info 共享 turndown 实例(atx 风格标题,移除冗余元素)
const turndownService = new TurndownService({
  headingStyle: 'atx',
  codeBlockStyle: 'fenced',
  bulletListMarker: '-',
});

// info 提取纯文本(去标签、折叠空白)
export function htmlToText(html: string): string {
  try {
    const { document } = parseHTML(html);

    // info 移除脚本、样式、noscript
    const removable = document.querySelectorAll('script,style,noscript');
    removable.forEach((node) => {
      node.parentNode?.removeChild(node);
    });

    const text = document.body?.textContent || '';
    return text.replace(/\s+/g, ' ').trim();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    aiLogger.warn(`[Builtin:Fetch] htmlToText 解析失败,回退正则: ${message}`);
    return html
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
}

// info 提取正文并转为 Markdown
// info 流程:readability 提取正文 HTML → turndown 转 Markdown;提取失败回退整页转换
export function htmlToMarkdown(html: string): string {
  try {
    const { document } = parseHTML(html);

    // info readability 提取正文
    const reader = new Readability(document as unknown as Document);
    const article = reader.parse();

    // info 优先转换 readability 提取的正文 HTML
    if (article?.content) {
      return turndownService.turndown(article.content);
    }

    // info readability 未提取到正文,回退转换 body
    const bodyHtml = document.body?.innerHTML || html;
    return turndownService.turndown(bodyHtml);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    aiLogger.warn(`[Builtin:Fetch] htmlToMarkdown 解析失败,回退纯文本: ${message}`);
    return htmlToText(html);
  }
}

