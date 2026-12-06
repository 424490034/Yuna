/**
 * pluginMarketIndexCore — 官方 dsh format:1 市场 index 的解析与转换（纯逻辑层）。
 *
 * 保持一致官方 `@deepseek-ai/dsh-plugin-market-index` 语义：
 *   - MarketIndex：format:1 + title/description(LocalizedText) + metadata + plugins[]；
 *   - MarketPlugin：name（npm 包名，索引内唯一）+ versions[]（精确 SemVer、唯一、降序）；
 *   - MarketSource：`{type:'npm'}` / `{type:'git', url(https), commit(40hex), path?}`；
 *   - 校验错误：`$.plugins[0].versions[1].version must be ...` 风格 JSON path 文案；
 *   - marketInstallTarget：npm → `name@version`；git → `git+<url>#<commit>&path:<path>`。
 *
 * 转换层把 index 折叠为内核 marketplace.json 条目（每插件取最新版本源），
 * 复用既有目录校验/安装/展示管线，无需新增发现面通道。
 */

import type { MarketplacePluginEntry } from './pluginInstall';

/** 校验错误（JSON path + 规则文案，保持一致官方 MarketIndexError） */
export class MarketIndexError extends Error {
  constructor(
    /** 错误字段路径（如 `$.plugins[0].name`） */
    public readonly indexPath: string,
    reason: string,
  ) {
    super(`${indexPath} ${reason}`);
    this.name = 'MarketIndexError';
  }
}

/** 本地化文本（官方 LocalizedText：字符串或语言键记录） */
export type MarketLocalizedText = string | Record<string, string>;

/** 市场 index 源声明（官方 MarketSource） */
export type MarketSource =
  | { type: 'npm'; registry?: string }
  | { type: 'git'; url: string; commit: string; path?: string };

/** 市场 index 单版本声明（官方 MarketVersion） */
export interface MarketVersion {
  version: string;
  publishTimestamp?: number;
  source: MarketSource;
  /** 官方 engines（本内核闸门读取插件 package.json 的同名声明） */
  engines?: Record<string, string>;
}

/** 市场 index 单插件声明（官方 MarketPlugin） */
export interface MarketPlugin {
  name: string;
  title?: MarketLocalizedText;
  description?: MarketLocalizedText;
  author?: string;
  homepage?: string;
  repository?: string;
  metadata?: {
    category?: string;
    keywords?: string[];
    labels?: string[];
  };
  versions: MarketVersion[];
}

/** 市场 index 顶层（官方 MarketIndex） */
export interface MarketIndex {
  format: 1;
  title?: MarketLocalizedText;
  description?: MarketLocalizedText;
  metadata?: {
    categories?: string[];
    labels?: string[];
  };
  plugins: MarketPlugin[];
}

/**
 * 精确 SemVer 字面量（官方语义：range/宽松形态一律拒绝）。
 * 项目内 semver 类型面不完整（rcompare 等不可用），故用本地正则与比较器。
 */
const EXACT_SEMVER_PATTERN =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+[0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*)?$/;

/** 是否普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** 是否非空字符串 */
function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/** 是否 LocalizedText（字符串或 string→string 记录） */
function isLocalizedText(value: unknown): value is MarketLocalizedText {
  if (isNonEmptyString(value)) {
    return true;
  }
  if (!isRecord(value)) {
    return false;
  }
  return Object.values(value).every((item) => typeof item === 'string');
}

/** 精确 SemVer（range/宽松形态一律拒绝） */
function isExactSemVer(value: unknown): value is string {
  return typeof value === 'string' && EXACT_SEMVER_PATTERN.test(value);
}

/** 解析精确 SemVer 的核心/预发布段（已通过 isExactSemVer 校验后调用） */
function parseSemVerParts(version: string): { core: [number, number, number]; prerelease: string[] } {
  const match = version.match(EXACT_SEMVER_PATTERN) as RegExpMatchArray;
  const core: [number, number, number] = [
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
  ];
  const prerelease = match[4] ? match[4].split('.') : [];
  return { core, prerelease };
}

/** 预发布标识符比较（SemVer 规则：数字先于字母、数字按值、字母按 ASCII） */
function comparePrereleaseIdentifier(a: string, b: string): number {
  const aNumeric = /^\d+$/.test(a);
  const bNumeric = /^\d+$/.test(b);
  if (aNumeric && bNumeric) {
    return Number(a) - Number(b);
  }
  if (aNumeric) {
    return -1;
  }
  if (bNumeric) {
    return 1;
  }
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * 精确 SemVer 比较器（官方 rcompare 同构：可直接用于 `Array.sort` 得到降序，最新在前）。
 *
 * @param a 版本 A
 * @param b 版本 B
 * @returns 负数表示 A 更新（a 应排在 b 前）
 */
export function compareExactSemVerDesc(a: string, b: string): number {
  const left = parseSemVerParts(b);
  const right = parseSemVerParts(a);
  for (let i = 0; i < 3; i += 1) {
    if (left.core[i] !== right.core[i]) {
      return left.core[i] - right.core[i];
    }
  }
  // info 无预发布 > 有预发布（1.0.0 > 1.0.0-alpha）
  if (left.prerelease.length === 0 && right.prerelease.length === 0) {
    return 0;
  }
  if (left.prerelease.length === 0) {
    return 1;
  }
  if (right.prerelease.length === 0) {
    return -1;
  }
  const length = Math.max(left.prerelease.length, right.prerelease.length);
  for (let i = 0; i < length; i += 1) {
    const leftId = left.prerelease[i];
    const rightId = right.prerelease[i];
    if (leftId === undefined) {
      return 1;
    }
    if (rightId === undefined) {
      return -1;
    }
    const order = comparePrereleaseIdentifier(leftId, rightId);
    if (order !== 0) {
      return order;
    }
  }
  return 0;
}

/** 40 位十六进制提交号 */
function isCommitSha(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{40}$/i.test(value);
}

/** 校验 MarketSource（合法返回结构，否则 null） */
function parseMarketSource(value: unknown): MarketSource | null {
  if (!isRecord(value)) {
    return null;
  }
  if (value.type === 'npm') {
    const source: MarketSource = { type: 'npm' };
    if (value.registry !== undefined) {
      if (!isNonEmptyString(value.registry)) {
        return null;
      }
      source.registry = value.registry.trim();
    }
    return source;
  }
  if (value.type === 'git') {
    const url = value.url;
    const commit = value.commit;
    if (!isNonEmptyString(url) || !/^https:\/\/\S+$/.test(url.trim())) {
      return null;
    }
    if (!isCommitSha(commit)) {
      return null;
    }
    const source: MarketSource = { type: 'git', url: url.trim(), commit: commit.toLowerCase() };
    if (value.path !== undefined) {
      if (!isNonEmptyString(value.path)) {
        return null;
      }
      source.path = value.path.trim();
    }
    return source;
  }
  return null;
}

/** 校验版本数组元素（合法返回结构，否则 null） */
function parseMarketVersion(value: unknown): MarketVersion | null {
  if (!isRecord(value)) {
    return null;
  }
  if (!isExactSemVer(value.version)) {
    return null;
  }
  const source = parseMarketSource(value.source);
  if (!source) {
    return null;
  }
  const parsed: MarketVersion = { version: value.version.trim(), source };
  if (value.publishTimestamp !== undefined) {
    if (typeof value.publishTimestamp !== 'number' || !Number.isFinite(value.publishTimestamp)) {
      return null;
    }
    parsed.publishTimestamp = value.publishTimestamp;
  }
  if (value.engines !== undefined) {
    if (!isRecord(value.engines)) {
      return null;
    }
    const engines: Record<string, string> = {};
    for (const [name, range] of Object.entries(value.engines)) {
      if (typeof range !== 'string') {
        return null;
      }
      engines[name] = range;
    }
    parsed.engines = engines;
  }
  return parsed;
}

/** 宽松字符串数组（全部元素为非空字符串，否则 null） */
function parseStringArray(value: unknown): string[] | null {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value) || !value.every((item) => isNonEmptyString(item))) {
    return null;
  }
  return (value as string[]).map((item) => item.trim());
}

/** 宽松插件 metadata（非法返回 null） */
function parsePluginMetadata(value: unknown): MarketPlugin['metadata'] | null {
  if (value === undefined) {
    return undefined;
  }
  if (!isRecord(value)) {
    return null;
  }
  const parsed: NonNullable<MarketPlugin['metadata']> = {};
  if (value.category !== undefined) {
    if (!isNonEmptyString(value.category)) {
      return null;
    }
    parsed.category = value.category.trim();
  }
  const keywords = parseStringArray(value.keywords);
  if (keywords === null) {
    return null;
  }
  if (keywords.length > 0) {
    parsed.keywords = keywords;
  }
  const labels = parseStringArray(value.labels);
  if (labels === null) {
    return null;
  }
  if (labels.length > 0) {
    parsed.labels = labels;
  }
  return parsed;
}

/** 宽松 index metadata（categories/labels 声明表） */
function parseIndexMetadata(value: unknown): MarketIndex['metadata'] {
  if (!isRecord(value)) {
    return undefined;
  }
  const parsed: NonNullable<MarketIndex['metadata']> = {};
  const categories = parseStringArray(value.categories);
  if (categories && categories.length > 0) {
    parsed.categories = categories;
  }
  const labels = parseStringArray(value.labels);
  if (labels && labels.length > 0) {
    parsed.labels = labels;
  }
  return parsed;
}

/**
 * 判断未知 JSON 值是否为市场 index（宽松探测，供直链/Git 源双解析分流）。
 * 规则：format === 1，或 plugins 为非空数组且每条目都带 versions 数组。
 *
 * @param value 下载得到的 JSON 值
 * @returns 是否市场 index
 */
export function isMarketIndexValue(value: unknown): boolean {
  if (!isRecord(value)) {
    return false;
  }
  if (value.format === 1) {
    return true;
  }
  if (!Array.isArray(value.plugins) || value.plugins.length === 0) {
    return false;
  }
  return value.plugins.every(
    (plugin) =>
      isRecord(plugin) &&
      Array.isArray(plugin.versions) &&
      plugin.versions.length > 0,
  );
}

/**
 * 校验并归一市场 index（官方 parseMarketIndex 同构：失败抛 MarketIndexError）。
 * 官方还会按 indexUrl 解析相对图标引用；本内核不支持 index 图标，暂不需要该参数。
 *
 * @param value 下载得到的 JSON 值
 * @returns 归一后的 index（versions 降序）
 */
export function parseMarketIndex(value: unknown): MarketIndex {
  if (!isRecord(value)) {
    throw new MarketIndexError('$', 'must be a JSON object');
  }
  if (value.format !== 1) {
    throw new MarketIndexError('$.format', 'must be 1');
  }
  if (value.title !== undefined && !isLocalizedText(value.title)) {
    throw new MarketIndexError('$.title', 'must be a localized text');
  }
  if (value.description !== undefined && !isLocalizedText(value.description)) {
    throw new MarketIndexError('$.description', 'must be a localized text');
  }
  if (!Array.isArray(value.plugins) || value.plugins.length === 0) {
    throw new MarketIndexError('$.plugins', 'must be a non-empty array');
  }
  const metadata = parseIndexMetadata(value.metadata);
  const plugins: MarketPlugin[] = [];
  const seenNames = new Set<string>();
  (value.plugins as unknown[]).forEach((entry, index) => {
    const pluginPath = `$.plugins[${index}]`;
    if (!isRecord(entry)) {
      throw new MarketIndexError(pluginPath, 'must be an object');
    }
    if (!isNonEmptyString(entry.name)) {
      throw new MarketIndexError(`${pluginPath}.name`, 'must be a non-empty string');
    }
    const trimmedName = entry.name.trim();
    const nameKey = trimmedName.toLowerCase();
    if (seenNames.has(nameKey)) {
      throw new MarketIndexError(`${pluginPath}.name`, `is duplicated ("${trimmedName}")`);
    }
    seenNames.add(nameKey);
    if (entry.title !== undefined && !isLocalizedText(entry.title)) {
      throw new MarketIndexError(`${pluginPath}.title`, 'must be a localized text');
    }
    if (entry.description !== undefined && !isLocalizedText(entry.description)) {
      throw new MarketIndexError(`${pluginPath}.description`, 'must be a localized text');
    }
    if (entry.author !== undefined && !isNonEmptyString(entry.author)) {
      throw new MarketIndexError(`${pluginPath}.author`, 'must be a string');
    }
    if (entry.homepage !== undefined && !isNonEmptyString(entry.homepage)) {
      throw new MarketIndexError(`${pluginPath}.homepage`, 'must be a string');
    }
    if (entry.repository !== undefined && !isNonEmptyString(entry.repository)) {
      throw new MarketIndexError(`${pluginPath}.repository`, 'must be a string');
    }
    const pluginMetadata = parsePluginMetadata(entry.metadata);
    if (pluginMetadata === null) {
      throw new MarketIndexError(`${pluginPath}.metadata`, 'must be a metadata object');
    }
    if (
      pluginMetadata?.category &&
      metadata?.categories &&
      metadata.categories.length > 0 &&
      !metadata.categories.includes(pluginMetadata.category)
    ) {
      throw new MarketIndexError(`${pluginPath}.metadata.category`, 'is not declared in index metadata.categories');
    }
    if (!Array.isArray(entry.versions) || entry.versions.length === 0) {
      throw new MarketIndexError(`${pluginPath}.versions`, 'must be a non-empty array');
    }
    const versions: MarketVersion[] = [];
    const seenVersions = new Set<string>();
    (entry.versions as unknown[]).forEach((item, versionIndex) => {
      const versionPath = `${pluginPath}.versions[${versionIndex}]`;
      const parsed = parseMarketVersion(item);
      if (!parsed) {
        // info 细分错误文案：精确版本非法 / 源声明非法
        if (isRecord(item) && !isExactSemVer(item.version)) {
          throw new MarketIndexError(`${versionPath}.version`, 'must be an exact SemVer version');
        }
        if (isRecord(item) && isExactSemVer(item.version) && !parseMarketSource(item.source)) {
          throw new MarketIndexError(`${versionPath}.source`, 'must be a npm or git source');
        }
        throw new MarketIndexError(versionPath, 'must be a valid market version');
      }
      const versionKey = parsed.version.toLowerCase();
      if (seenVersions.has(versionKey)) {
        throw new MarketIndexError(`${versionPath}.version`, `is duplicated ("${parsed.version}")`);
      }
      seenVersions.add(versionKey);
      versions.push(parsed);
    });
    // info 官方语义：versions 按精确 SemVer 降序（rcompare），最新在前
    versions.sort((a, b) => compareExactSemVerDesc(a.version, b.version));
    plugins.push({
      name: trimmedName,
      ...(entry.title !== undefined ? { title: entry.title as MarketLocalizedText } : {}),
      ...(entry.description !== undefined ? { description: entry.description as MarketLocalizedText } : {}),
      ...(isNonEmptyString(entry.author) ? { author: entry.author.trim() } : {}),
      ...(isNonEmptyString(entry.homepage) ? { homepage: entry.homepage.trim() } : {}),
      ...(isNonEmptyString(entry.repository) ? { repository: entry.repository.trim() } : {}),
      ...(pluginMetadata && Object.keys(pluginMetadata).length > 0 ? { metadata: pluginMetadata } : {}),
      versions,
    });
  });
  return {
    format: 1,
    ...(value.title !== undefined ? { title: value.title as MarketLocalizedText } : {}),
    ...(value.description !== undefined ? { description: value.description as MarketLocalizedText } : {}),
    ...(metadata ? { metadata } : {}),
    plugins,
  };
}

/** LocalizedText → 展示文本（优先 zh-CN，其次 en，再次首个值） */
export function localizedTextToText(value: MarketLocalizedText | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value === 'string') {
    return value.trim() || undefined;
  }
  const entries = Object.entries(value);
  if (entries.length === 0) {
    return undefined;
  }
  const preferred = entries.find(([key]) => key === 'zh-CN') ?? entries.find(([key]) => key === 'en');
  const text = (preferred?.[1] ?? entries[0][1]).trim();
  return text || undefined;
}

/**
 * 官方 marketInstallTarget：版本源 → 安装 spec 字符串。
 * npm → `name@version`；git → `git+<url>#<commit>&path:<path>`。
 *
 * @param name 插件 npm 包名
 * @param version 版本声明
 * @returns 安装 spec
 */
export function marketInstallTarget(name: string, version: MarketVersion): string {
  if (version.source.type === 'npm') {
    return `${name}@${version.version}`;
  }
  const url = version.source.url.endsWith('.git') ? version.source.url : `${version.source.url}.git`;
  const suffix = version.source.path ? `&path:/${version.source.path.replace(/^\/+|\/+$/g, '')}` : '';
  return `git+${url}#${version.source.commit}${suffix}`;
}

/**
 * 版本源 → 内核 MarketplacePluginEntry.source（复用既有安装管线）。
 * npm → `{source:'npm', spec:'name@version'}`；git → `{source:'git', url, ref:commit}`；path → git-subdir。
 *
 * @param name 插件 npm 包名
 * @param version 版本声明
 * @returns 插件条目 source
 */
export function marketSourceToPluginEntrySource(name: string, version: MarketVersion): Record<string, string> {
  if (version.source.type === 'npm') {
    return { source: 'npm', spec: `${name}@${version.version}` };
  }
  const target: Record<string, string> = {
    source: version.source.path ? 'git-subdir' : 'git',
    url: version.source.url,
    ref: version.source.commit,
  };
  if (version.source.path) {
    target.path = version.source.path;
  }
  return target;
}

/** 由 index 标题与源地址推导市场名（清单 name 唯一键） */
export function marketNameFromIndex(index: MarketIndex, indexUrl: string): string {
  const title = localizedTextToText(index.title);
  if (title) {
    return title;
  }
  try {
    const parsed = new URL(indexUrl);
    const segments = parsed.pathname.split('/').filter((segment) => segment && segment !== 'index.json');
    const last = segments[segments.length - 1] ?? '';
    const slug = last
      .replace(/\.json$/i, '')
      .replace(/[^\w.-]+/g, '-')
      .replace(/^-+|-+$/g, '');
    if (slug) {
      return slug;
    }
    return parsed.hostname;
  } catch {
    return 'market-index';
  }
}

/**
 * 把市场 index 折叠为内核 marketplace.json（每插件取最新版本源）。
 * 转换结果直接复用既有目录校验/安装/展示管线。
 *
 * @param index 已校验的 index
 * @param indexUrl index 源地址（市场名推导用）
 * @returns marketplace.json 数据
 */
export function indexToMarketplaceManifestData(
  index: MarketIndex,
  indexUrl: string,
): { name: string; metadata: Record<string, unknown>; plugins: MarketplacePluginEntry[] } {
  return {
    name: marketNameFromIndex(index, indexUrl),
    metadata: {
      marketIndex: {
        title: index.title,
        description: index.description,
        categories: index.metadata?.categories,
        labels: index.metadata?.labels,
      },
    },
    plugins: index.plugins.map((plugin) => {
      const latest = plugin.versions[0];
      const description = localizedTextToText(plugin.description) ?? localizedTextToText(plugin.title);
      const displayName = localizedTextToText(plugin.title);
      const entry: MarketplacePluginEntry = {
        name: plugin.name,
        ...(description ? { description } : {}),
        version: latest.version,
        ...(plugin.metadata?.category ? { category: plugin.metadata.category } : {}),
        ...(plugin.metadata?.keywords?.length ? { tags: plugin.metadata.keywords } : {}),
        source: marketSourceToPluginEntrySource(plugin.name, latest),
        ...(displayName ? { interface: { displayName } } : {}),
      };
      return entry;
    }),
  };
}
