// info NuGet 包页抓取器(v3-flatcontainer 元数据接口)

import type { ScrapeOptions, ScrapeResult, Scraper } from './types';
import { asString, boldField, finalizeContent, fetchJson } from './utils';

// info NuGet 域名(含 www)
const HOSTS = ['nuget.org'];

// info flatcontainer nuspec 元数据结构(仅取需要字段)
interface NugetNuspec {
  // info 包标识
  id?: unknown;
  // info 版本
  version?: unknown;
  // info 描述
  description?: unknown;
  // info 作者
  authors?: unknown;
  // info 项目链接
  projectUrl?: unknown;
  // info 许可证地址
  licenseUrl?: unknown;
  // info 标签
  tags?: unknown;
}

// info flatcontainer 响应包装
interface NugetFlatContainer {
  // info versions 列表
  versions?: unknown;
}

// info 从 URL 提取包标识与可选版本
function extractPackageTarget(
  url: string,
): { packageName: string; version: string | null } | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, '');
    if (!HOSTS.includes(host)) return null;
    const match = parsed.pathname.match(/^\/packages\/([^/]+)(?:\/([^/]+))?/i);
    if (!match) return null;
    return {
      packageName: decodeURIComponent(match[1]),
      version: match[2] ? decodeURIComponent(match[2]) : null,
    };
  } catch {
    return null;
  }
}

// info 抓取 NuGet 包元数据并转为 markdown
async function scrape(url: string, opts?: ScrapeOptions): Promise<ScrapeResult> {
  // info 包定位失败即失败
  const target = extractPackageTarget(url);
  if (!target) throw new Error(`无法从 URL 解析 NuGet 包: ${url}`);
  // info flatcontainer 要求小写包 ID
  const lowerId = target.packageName.toLowerCase();

  // info 请求版本列表
  const flat = await fetchJson<NugetFlatContainer>(
    `https://api.nuget.org/v3-flatcontainer/${encodeURIComponent(lowerId)}/index.json`,
    opts,
  );
  // info 版本数组安全提取
  const versions = Array.isArray(flat.versions)
    ? flat.versions.filter((v): v is string => typeof v === 'string')
    : [];
  if (versions.length === 0) throw new Error(`NuGet 接口未返回版本: ${target.packageName}`);

  // info 优先取 URL 指定版本,否则取最新版本
  const resolvedVersion =
    target.version && versions.includes(target.version)
      ? target.version
      : versions[versions.length - 1];

  // info 请求该版本 nuspec 元数据(失败降级仅版本列表)
  let nuspec: NugetNuspec = {};
  try {
    const wrapped = await fetchJson<{ metadata?: NugetNuspec }>(
      `https://api.nuget.org/v3-flatcontainer/${encodeURIComponent(lowerId)}/${encodeURIComponent(resolvedVersion)}/nuget.json`,
      opts,
    );
    nuspec = wrapped.metadata ?? {};
  } catch {
    // info 元数据缺失时降级输出
  }

  // info 组装 markdown 输出
  const id = asString(nuspec.id) || target.packageName;
  let md = `# ${id}\n\n`;
  if (asString(nuspec.description)) md += `${asString(nuspec.description)}\n\n`;
  md += `**版本:** ${asString(nuspec.version) || resolvedVersion}\n`;
  md += boldField('作者', asString(nuspec.authors));
  md += boldField('项目链接', asString(nuspec.projectUrl));
  md += boldField('许可证地址', asString(nuspec.licenseUrl));

  // info 标签行
  const tags = Array.isArray(nuspec.tags)
    ? nuspec.tags.filter((t): t is string => typeof t === 'string')
    : [];
  if (tags.length) md += `**标签:** ${tags.join(', ')}\n`;

  // info 版本列表(最多展示 10 个)
  md += `\n## 版本列表\n\n`;
  for (const ver of versions.slice(-10).reverse()) md += `- ${ver}\n`;

  return {
    title: id,
    url,
    content: finalizeContent(md),
    fetchedAt: new Date().toISOString(),
  };
}

// info NuGet 抓取器实例
export const nugetScraper: Scraper = {
  id: 'nuget',
  hosts: HOSTS,
  scrape,
};

// info 供测试使用的包定位解析函数
export const parseNugetTarget = extractPackageTarget;
