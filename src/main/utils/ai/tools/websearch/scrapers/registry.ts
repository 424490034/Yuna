// info 站点抓取器注册表:URL 路由匹配 + 批量抓取入口

import type { ScrapeFailure, ScrapeOptions, ScrapeResult, Scraper } from './types';
import { fetchText, finalizeContent, toMarkdown } from './utils';
import { arxivScraper } from './arxiv';
import { npmScraper } from './npm';
import { pypiScraper } from './pypi';
import { githubScraper } from './github';
import { mdnScraper } from './mdn';
import { stackOverflowScraper } from './stackoverflow';
import { wikipediaScraper } from './wikipedia';
import { hackerNewsScraper } from './hackernews';
import { cratesIoScraper } from './crates-io';
import { nugetScraper } from './nuget';
import { pubMedScraper } from './pubmed';
import { semanticScholarScraper } from './semantic-scholar';
import { biorxivScraper } from './biorxiv';
import { crossrefScraper } from './crossref';
import { openLibraryScraper } from './openlibrary';
import { redditScraper } from './reddit';
import { youtubeScraper } from './youtube';

// info 批量抓取返回结构
export interface ScrapeBatchResult {
  // info 成功结果列表
  results: ScrapeResult[];
  // info 失败列表(url + 原因)
  failures: ScrapeFailure[];
}

// info 全部站点抓取器(id → scraper)
export const scraperRegistry: Readonly<Record<string, Scraper>> = {
  arxiv: arxivScraper,
  npm: npmScraper,
  pypi: pypiScraper,
  github: githubScraper,
  mdn: mdnScraper,
  stackoverflow: stackOverflowScraper,
  wikipedia: wikipediaScraper,
  hackernews: hackerNewsScraper,
  'crates-io': cratesIoScraper,
  nuget: nugetScraper,
  pubmed: pubMedScraper,
  'semantic-scholar': semanticScholarScraper,
  biorxiv: biorxivScraper,
  crossref: crossrefScraper,
  openlibrary: openLibraryScraper,
  reddit: redditScraper,
  youtube: youtubeScraper,
};

// info 扁平化抓取器列表(按注册顺序)
const allScrapers: Scraper[] = Object.values(scraperRegistry);

// info 主机名是否命中抓取器 hosts 列表(支持 wikipedia.org 匹配 en.wikipedia.org 子域)
function hostMatches(hostname: string, hosts: readonly string[]): boolean {
  const normalized = hostname.toLowerCase().replace(/^www\./, '');
  return hosts.some(
    (host) => normalized === host || normalized.endsWith(`.${host}`),
  );
}

// info 按 URL 查找匹配的抓取器(无匹配返回 null)
export function matchScraper(url: string): Scraper | null {
  try {
    const hostname = new URL(url).hostname;
    return allScrapers.find((scraper) => hostMatches(hostname, scraper.hosts)) ?? null;
  } catch {
    return null;
  }
}

// info 通用降级抓取(无专用抓取器时抓 HTML 转正文 markdown)
async function scrapeWithGenericFetch(url: string, opts?: ScrapeOptions): Promise<ScrapeResult> {
  // info 抓取原始 HTML
  const html = await fetchText(url, opts);
  // info 抽取正文并转 markdown
  const content = finalizeContent(toMarkdown(html));
  // info 标题回退链:og:title > title 标签 > URL
  const ogMatch = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
  const titleMatch = html.match(/<title[^>]*>([^<]*)<\/title>/i);
  const title = (ogMatch?.[1] ?? titleMatch?.[1] ?? url).trim();

  return {
    title,
    url,
    content,
    fetchedAt: new Date().toISOString(),
  };
}

// info 批量抓取入口(逐 URL 匹配专用抓取器,无匹配走通用抓取)
export async function scrapeUrls(
  urls: string[],
  opts?: ScrapeOptions,
): Promise<ScrapeBatchResult> {
  // info 并发抓取并收集成败
  const settled = await Promise.allSettled(
    urls.map(async (url) => {
      // info 优先专用抓取器,失败降级通用抓取
      const scraper = matchScraper(url);
      if (scraper) {
        try {
          return await scraper.scrape(url, opts);
        } catch (scraperError) {
          // info 专用抓取失败时降级通用抓取
          try {
            return await scrapeWithGenericFetch(url, opts);
          } catch {
            throw scraperError instanceof Error
              ? scraperError
              : new Error(String(scraperError));
          }
        }
      }
      return scrapeWithGenericFetch(url, opts);
    }),
  );

  // info 归集结果
  const results: ScrapeResult[] = [];
  const failures: ScrapeFailure[] = [];
  settled.forEach((item, index) => {
    if (item.status === 'fulfilled') {
      results.push(item.value);
    } else {
      failures.push({
        url: urls[index],
        error: item.reason instanceof Error ? item.reason.message : String(item.reason),
      });
    }
  });

  return { results, failures };
}
