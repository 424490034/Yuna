// info crates.io 包页抓取器(api.crates.io 公开 API,需显式 UA)

import type { ScrapeOptions, ScrapeResult, Scraper } from './types';
import { SCRAPE_USER_AGENT, asNumber, asString, boldField, finalizeContent, fetchJson } from './utils';

// info crates.io 域名(含 www)
const HOSTS = ['crates.io'];

// info crates.io API 返回结构(仅取需要字段)
interface CratesIoResponse {
  // info crate 主体
  crate?: {
    name?: unknown;
    description?: unknown;
    downloads?: unknown;
    recent_downloads?: unknown;
    max_version?: unknown;
    repository?: unknown;
    homepage?: unknown;
    documentation?: unknown;
    keywords?: unknown;
    categories?: unknown;
  };
  // info 版本列表
  versions?: Array<{
    num?: unknown;
    license?: unknown;
    created_at?: unknown;
  }>;
}

// info 从 URL 提取 crate 名(/crates/x 或 /crates/x/version)
function extractCrateName(url: string): string | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, '');
    if (!HOSTS.includes(host)) return null;
    const match = parsed.pathname.match(/^\/crates\/([^/]+)/);
    return match ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
}

// info 抓取 crate 元数据并转为 markdown
async function scrape(url: string, opts?: ScrapeOptions): Promise<ScrapeResult> {
  // info crate 名提取失败即失败
  const crateName = extractCrateName(url);
  if (!crateName) throw new Error(`无法从 URL 解析 crate 名: ${url}`);

  // info crates.io API 强制要求自定义 UA
  const data = await fetchJson<CratesIoResponse>(
    `https://crates.io/api/v1/crates/${encodeURIComponent(crateName)}`,
    { ...opts, headers: { 'User-Agent': SCRAPE_USER_AGENT } },
  );
  const crate = data.crate ?? {};

  // info 组装 markdown 输出
  const name = asString(crate.name) || crateName;
  let md = `# ${name}\n\n`;
  if (asString(crate.description)) md += `${asString(crate.description)}\n\n`;
  md += `**最新版本:** ${asString(crate.max_version) || '未知'}\n`;
  md += `**下载量:** ${asNumber(crate.downloads)} 总计 · ${asNumber(crate.recent_downloads)} 近期\n\n`;
  md += boldField('仓库', asString(crate.repository));
  md += boldField('主页', asString(crate.homepage));
  md += boldField('文档', asString(crate.documentation));

  // info 关键词与分类
  const keywords = Array.isArray(crate.keywords)
    ? crate.keywords.filter((k): k is string => typeof k === 'string')
    : [];
  if (keywords.length) md += `**关键词:** ${keywords.join(', ')}\n`;
  const categories = Array.isArray(crate.categories)
    ? crate.categories.filter((c): c is string => typeof c === 'string')
    : [];
  if (categories.length) md += `**分类:** ${categories.join(', ')}\n`;

  // info 近期版本列表
  if (Array.isArray(data.versions) && data.versions.length > 0) {
    md += `\n## 近期版本\n\n`;
    for (const ver of data.versions.slice(0, 5)) {
      const date = asString(ver.created_at).split('T')[0];
      md += `- **${asString(ver.num) || '未知'}** (${date || '未知日期'}) · 许可证 ${asString(ver.license) || '未知'}\n`;
    }
  }

  return {
    title: name,
    url,
    content: finalizeContent(md),
    fetchedAt: new Date().toISOString(),
  };
}

// info crates.io 抓取器实例
export const cratesIoScraper: Scraper = {
  id: 'crates-io',
  hosts: HOSTS,
  scrape,
};

// info 供测试使用的 crate 名提取函数
export const extractCratesIoName = extractCrateName;
