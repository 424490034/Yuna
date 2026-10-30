// info GitHub 仓库抓取器(匿名 API: 仓库信息 + README base64 解码)

import type { ScrapeOptions, ScrapeResult, Scraper } from './types';
import { asString, boldField, finalizeContent, fetchJson } from './utils';

// info GitHub 域名(含 www)
const HOSTS = ['github.com'];

// info 仓库 API 返回结构(仅取需要字段)
interface GithubRepoMeta {
  // info 仓库全名 owner/repo
  full_name?: unknown;
  // info 描述
  description?: unknown;
  // info 主语言
  language?: unknown;
  // info star 数
  stargazers_count?: unknown;
  // info fork 数
  forks_count?: unknown;
  // info 开放议题数
  open_issues_count?: unknown;
  // info 默认分支
  default_branch?: unknown;
  // info 主页
  homepage?: unknown;
  // info 话题标签
  topics?: unknown;
  // info 许可证对象
  license?: { spdx_id?: unknown } | null;
}

// info README API 返回结构
interface GithubReadme {
  // info base64 编码内容(含换行)
  content?: unknown;
  // info 编码方式
  encoding?: unknown;
}

// info 从 URL 提取 owner/repo(路径前两段)
function extractRepoSlug(url: string): { owner: string; repo: string } | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, '');
    if (!HOSTS.includes(host)) return null;
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length < 2) return null;
    return { owner: parts[0], repo: parts[1].replace(/\.git$/, '') };
  } catch {
    return null;
  }
}

// info 解码 README base64 内容为 UTF-8 文本
function decodeReadme(readme: GithubReadme): string {
  if (asString(readme.encoding) !== 'base64') return '';
  const raw = asString(readme.content).replace(/\n/g, '');
  if (!raw) return '';
  try {
    return Buffer.from(raw, 'base64').toString('utf-8');
  } catch {
    return '';
  }
}

// info 数值字段安全转字符串(缺失时给占位)
function numericToString(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : '0';
}

// info 抓取仓库信息与 README 并转为 markdown
async function scrape(url: string, opts?: ScrapeOptions): Promise<ScrapeResult> {
  // info owner/repo 提取失败即失败
  const slug = extractRepoSlug(url);
  if (!slug) throw new Error(`无法从 URL 解析 GitHub 仓库: ${url}`);

  // info 并行请求仓库信息与 README
  const repoUrl = `https://api.github.com/repos/${slug.owner}/${slug.repo}`;
  const [repoMeta, readme] = await Promise.all([
    fetchJson<GithubRepoMeta>(repoUrl, opts),
    fetchJson<GithubReadme>(`${repoUrl}/readme`, opts).catch(() => ({}) as GithubReadme),
  ]);

  // info 仓库全名(缺失时回退 URL 解析值)
  const fullName = asString(repoMeta.full_name) || `${slug.owner}/${slug.repo}`;

  // info 组装 markdown 输出
  let md = `# ${fullName}\n\n`;
  if (asString(repoMeta.description)) md += `${asString(repoMeta.description)}\n\n`;
  md += `**Stars:** ${numericToString(repoMeta.stargazers_count)} · `;
  md += `**Forks:** ${numericToString(repoMeta.forks_count)} · `;
  md += `**Issues:** ${numericToString(repoMeta.open_issues_count)}\n`;
  md += boldField('主语言', asString(repoMeta.language));
  md += boldField('默认分支', asString(repoMeta.default_branch));
  md += boldField('主页', asString(repoMeta.homepage));
  md += boldField('许可证', asString(repoMeta.license?.spdx_id));

  // info 话题标签行
  const topics = Array.isArray(repoMeta.topics)
    ? repoMeta.topics.filter((t): t is string => typeof t === 'string')
    : [];
  if (topics.length) md += `**Topics:** ${topics.join(', ')}\n`;

  // info README 内容
  const readmeText = decodeReadme(readme);
  if (readmeText) md += `\n---\n\n## README\n\n${readmeText}\n`;

  return {
    title: fullName,
    url,
    content: finalizeContent(md),
    fetchedAt: new Date().toISOString(),
  };
}

// info GitHub 抓取器实例
export const githubScraper: Scraper = {
  id: 'github',
  hosts: HOSTS,
  scrape,
};

// info 供测试使用的仓库 slug 提取函数
export const extractGithubRepoSlug = extractRepoSlug;
