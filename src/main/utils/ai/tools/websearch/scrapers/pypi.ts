// info PyPI 包页抓取器(pypi.org/pypi/x/json 公开 JSON API)

import type { ScrapeOptions, ScrapeResult, Scraper } from './types';
import { asString, boldField, finalizeContent, fetchJson } from './utils';

// info PyPI 域名(含 www)
const HOSTS = ['pypi.org'];

// info PyPI JSON API 返回结构(仅取需要字段)
interface PypiPackageMeta {
  // info info 节点
  info?: {
    name?: unknown;
    version?: unknown;
    summary?: unknown;
    author?: unknown;
    license?: unknown;
    home_page?: unknown;
    requires_python?: unknown;
    keywords?: unknown;
    project_urls?: unknown;
  };
}

// info 从 URL 提取包名(/project/x 或 /project/x/version)
function extractPackageName(url: string): string | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, '');
    if (!HOSTS.includes(host)) return null;
    const match = parsed.pathname.match(/^\/project\/([^/]+)/);
    return match ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
}

// info 抓取 PyPI 包元数据并转为 markdown
async function scrape(url: string, opts?: ScrapeOptions): Promise<ScrapeResult> {
  // info 包名提取失败即失败
  const packageName = extractPackageName(url);
  if (!packageName) throw new Error(`无法从 URL 解析 PyPI 包名: ${url}`);

  // info 调用 JSON API
  const data = await fetchJson<PypiPackageMeta>(
    `https://pypi.org/pypi/${encodeURIComponent(packageName)}/json`,
    opts,
  );
  const info = data.info ?? {};

  // info 组装 markdown 输出
  const name = asString(info.name) || packageName;
  let md = `# ${name}\n\n`;
  if (asString(info.summary)) md += `${asString(info.summary)}\n\n`;
  md += `**最新版本:** ${asString(info.version) || '未知'}\n`;
  md += boldField('作者', asString(info.author));
  md += boldField('许可证', asString(info.license));
  md += boldField('Python 要求', asString(info.requires_python));
  md += boldField('主页', asString(info.home_page));

  // info 项目链接列表
  if (typeof info.project_urls === 'object' && info.project_urls !== null) {
    const entries = Object.entries(info.project_urls as Record<string, unknown>).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    );
    if (entries.length) {
      md += '\n**项目链接:**\n';
      for (const [label, link] of entries) md += `- ${label}: ${link}\n`;
    }
  }

  // info 关键词行
  const keywords = asString(info.keywords);
  if (keywords) md += `**关键词:** ${keywords}\n`;

  return {
    title: name,
    url,
    content: finalizeContent(md),
    fetchedAt: new Date().toISOString(),
  };
}

// info PyPI 抓取器实例
export const pypiScraper: Scraper = {
  id: 'pypi',
  hosts: HOSTS,
  scrape,
};

// info 供测试使用的包名提取函数
export const extractPypiPackageName = extractPackageName;
