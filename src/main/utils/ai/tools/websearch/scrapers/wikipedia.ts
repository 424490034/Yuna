// info 维基百科条目抓取器(REST summary + 移动版正文解析)

import { parseHTML } from 'linkedom';
import type { ScrapeOptions, ScrapeResult, Scraper } from './types';
import { finalizeContent, fetchJson, fetchText, toText } from './utils';

// info 主域(hosts 匹配按后缀规则覆盖语言子域)
const HOSTS = ['wikipedia.org'];

// info REST summary 返回结构(仅取需要字段)
interface WikiSummary {
  title?: unknown;
  description?: unknown;
  extract?: unknown;
}

// info 从 URL 提取语言与条目标题(/wiki/X)
function extractWikiTarget(url: string): { lang: string; title: string } | null {
  try {
    const parsed = new URL(url);
    const match = parsed.hostname.match(/^([a-z-]+)\.wikipedia\.org$/);
    if (!match) return null;
    const titleMatch = parsed.pathname.match(/^\/wiki\/(.+?)(?:#.*)?$/);
    if (!titleMatch) return null;
    return { lang: match[1], title: decodeURIComponent(titleMatch[1]) };
  } catch {
    return null;
  }
}

// info 抓取条目摘要与正文并转为 markdown
async function scrape(url: string, opts?: ScrapeOptions): Promise<ScrapeResult> {
  // info 定位失败即失败
  const target = extractWikiTarget(url);
  if (!target) throw new Error(`无法从 URL 解析维基百科条目: ${url}`);
  const { lang, title } = target;

  // info 编码后的条目路径
  const encodedTitle = encodeURIComponent(title);

  // info 请求 REST summary(失败时 title 回退 URL 提取值)
  let summaryTitle = title;
  let description = '';
  let extract = '';
  try {
    const summary = await fetchJson<WikiSummary>(
      `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodedTitle}`,
      opts,
    );
    summaryTitle =
      typeof summary.title === 'string' && summary.title ? summary.title : title;
    description = typeof summary.description === 'string' ? summary.description : '';
    extract = typeof summary.extract === 'string' ? summary.extract : '';
  } catch {
    // info 摘要失败不阻塞正文抓取
  }

  // info 组装 markdown 头部
  let md = `# ${summaryTitle}\n\n`;
  if (description) md += `*${description}*\n\n`;
  if (extract) md += `${extract}\n\n---\n\n`;

  // info 请求移动版 HTML 提取正文段落(失败降级仅摘要)
  try {
    const mobileHtml = await fetchText(
      `https://${lang}.wikipedia.org/api/rest_v1/page/mobile-html/${encodedTitle}`,
      opts,
    );
    const { document } = parseHTML(mobileHtml);
    // info 收集正文段落(跳过参考文献等章节)
    const skipHeadings = new Set([
      '参考文献',
      '外部链接',
      '参见',
      '注释',
      '延伸阅读',
      'References',
      'External links',
      'See also',
      'Notes',
      'Further reading',
    ]);
    const sections = Array.from(document.querySelectorAll('section'));
    for (const section of sections) {
      const heading = section.querySelector('h2, h3, h4');
      const headingText = heading?.textContent?.trim() ?? '';
      if (headingText && skipHeadings.has(headingText)) continue;
      if (headingText) md += `## ${headingText}\n\n`;
      const paragraphs = Array.from(section.querySelectorAll('p'));
      for (const p of paragraphs) {
        const text = toText(p.innerHTML).trim();
        if (text.length > 20) md += `${text}\n\n`;
      }
    }
  } catch {
    // info 正文失败时保留摘要输出
  }

  // info 完全无内容视为失败
  const content = finalizeContent(md);
  if (!content) throw new Error(`维基百科条目无可用内容: ${url}`);

  return {
    title: summaryTitle,
    url,
    content,
    fetchedAt: new Date().toISOString(),
  };
}

// info 维基百科抓取器实例
export const wikipediaScraper: Scraper = {
  id: 'wikipedia',
  hosts: HOSTS,
  scrape,
};

// info 供测试使用的定位解析函数
export const parseWikipediaTarget = extractWikiTarget;
