// info npm 包页抓取器(registry.npmjs.org 公开 API)

import type { ScrapeOptions, ScrapeResult, Scraper } from './types';
import { asString, boldField, finalizeContent, fetchJson } from './utils';

// info npm 官网域名(含 www)
const HOSTS = ['npmjs.com'];

// info registry /latest 返回的包元数据(仅取需要字段)
interface NpmPackageMeta {
  // info 包名
  name?: unknown;
  // info 最新版本
  version?: unknown;
  // info 描述
  description?: unknown;
  // info 许可证(字符串或对象)
  license?: unknown;
  // info 主页
  homepage?: unknown;
  // info 仓库(字符串或对象)
  repository?: unknown;
  // info 关键词
  keywords?: unknown;
  // info README 原文
  readme?: unknown;
}

// info 从 URL 提取包名(支持 @scope/name)
function extractPackageName(url: string): string | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, '');
    if (!HOSTS.includes(host)) return null;
    const match = parsed.pathname.match(/^\/package\/(@[^/]+\/[^/]+|[^/]+)/);
    return match ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
}

// info 归一化许可证字段(对象形式取 type)
function normalizeLicense(license: unknown): string {
  if (typeof license === 'string') return license;
  if (typeof license === 'object' && license !== null) {
    const record = license as Record<string, unknown>;
    if (typeof record.type === 'string') return record.type;
  }
  return '';
}

// info 归一化仓库字段(对象形式取 url,去掉 git+ 前缀与 .git 后缀)
function normalizeRepository(repository: unknown): string {
  // info 最终 URL 字符串
  let raw = '';
  if (typeof repository === 'string') raw = repository;
  if (typeof repository === 'object' && repository !== null) {
    const record = repository as Record<string, unknown>;
    if (typeof record.url === 'string') raw = record.url;
  }
  return raw.replace(/^git\+/, '').replace(/\.git$/, '');
}

// info 抓取 npm 包元数据并转为 markdown
async function scrape(url: string, opts?: ScrapeOptions): Promise<ScrapeResult> {
  // info 包名提取失败即失败
  const packageName = extractPackageName(url);
  if (!packageName) throw new Error(`无法从 URL 解析 npm 包名: ${url}`);

  // info 调用 registry latest 接口
  const meta = await fetchJson<NpmPackageMeta>(
    `https://registry.npmjs.org/${encodeURIComponent(packageName)}/latest`,
    opts,
  );

  // info 组装 markdown 输出
  const name = asString(meta.name) || packageName;
  let md = `# ${name}\n\n`;
  if (asString(meta.description)) md += `${asString(meta.description)}\n\n`;
  md += `**最新版本:** ${asString(meta.version) || '未知'}\n`;
  md += boldField('许可证', normalizeLicense(meta.license));
  md += boldField('主页', asString(meta.homepage));
  md += boldField('仓库', normalizeRepository(meta.repository));

  // info 关键词行
  const keywords = Array.isArray(meta.keywords)
    ? meta.keywords.filter((k): k is string => typeof k === 'string')
    : [];
  if (keywords.length) md += `**关键词:** ${keywords.join(', ')}\n`;

  // info README 片段
  const readme = asString(meta.readme);
  if (readme) md += `\n---\n\n## README\n\n${readme}\n`;

  return {
    title: name,
    url,
    content: finalizeContent(md),
    fetchedAt: new Date().toISOString(),
  };
}

// info npm 抓取器实例
export const npmScraper: Scraper = {
  id: 'npm',
  hosts: HOSTS,
  scrape,
};

// info 供测试使用的包名提取函数
export const extractNpmPackageName = extractPackageName;
