import type {
  MarketplaceIndexEntry,
  MarketplaceIndexFile,
  MarketplaceOrigin,
  MarketplaceSource,
} from './types';
import {
  asRecord,
  defaultListingText,
  isHttpsUrl,
  isMarketplaceChannel,
  isNonEmptyString,
  parseEngines,
  parseListing,
  parsePackageRef,
  readOptionalString,
  readStringList,
} from './schemaCommon';

export {
  isHttpsUrl,
  isMarketplaceChannel,
  parseListing,
  resolveListing,
} from './schemaCommon';

/** 解析市场源（URL 协议由调用方校验） */
export const parseMarketplaceSource = (
  value: unknown,
): MarketplaceSource | null => {
  const record = asRecord(value);
  if (!record || !isNonEmptyString(record.url)) {
    return null;
  }
  return {
    url: record.url.trim(),
    channel: isMarketplaceChannel(record.channel) ? record.channel : 'stable',
  };
};

/** 解析可选的来源类型 */
const parseOrigin = (value: unknown): MarketplaceOrigin | undefined => {
  if (value === undefined) {
    return undefined;
  }
  if (value !== 'community' && value !== 'builtin') {
    throw new Error('远程插件来源类型非法');
  }
  return value;
};

/** 解析可选的签名密钥标识 */
const parseSignerKeyId = (value: unknown): string | undefined => {
  if (value === undefined) {
    return undefined;
  }
  if (!isNonEmptyString(value) || value.length > 128) {
    throw new Error('远程插件签名密钥标识非法');
  }
  return value;
};

/** 应用 v1/v2 共有的可选扩展字段 */
const applyOptionalFields = (
  entry: MarketplaceIndexEntry,
  record: Record<string, unknown>,
): void => {
  const authorUrl = readOptionalString(record.authorUrl, 'authorUrl');
  if (authorUrl !== undefined) {
    if (!isHttpsUrl(authorUrl)) {
      throw new Error(`远程插件作者主页必须使用 HTTPS：${entry.id}`);
    }
    entry.authorUrl = authorUrl;
  }
  const engines = parseEngines(record.engines);
  if (engines) {
    entry.engines = engines;
  }
  const hostPermissions = readStringList(
    record.hostPermissions,
    'hostPermissions',
    false,
  );
  if (hostPermissions.length > 0) {
    entry.hostPermissions = hostPermissions;
  }
  const categories = readStringList(record.categories, 'categories', false);
  if (categories.length > 0) {
    entry.categories = categories;
  }
  const repository = readOptionalString(record.repository, 'repository');
  if (repository !== undefined) {
    entry.repository = repository;
  }
  const icon = readOptionalString(record.icon, 'icon');
  if (icon !== undefined) {
    entry.icon = icon;
  }
  const screenshots = readStringList(record.screenshots, 'screenshots', false);
  if (screenshots.length > 0) {
    entry.screenshots = screenshots;
  }
  const updatedAt = readOptionalString(record.updatedAt, 'updatedAt');
  if (updatedAt !== undefined) {
    entry.updatedAt = updatedAt;
  }
  if (record.featured !== undefined) {
    if (typeof record.featured !== 'boolean') {
      throw new Error(`远程插件精选标记非法：${entry.id}`);
    }
    entry.featured = record.featured;
  }
  const signerKeyId = parseSignerKeyId(record.signerKeyId);
  if (signerKeyId !== undefined) {
    entry.signerKeyId = signerKeyId;
  }
};

/** 解析 v1 条目 */
const parseV1Entry = (record: Record<string, unknown>): MarketplaceIndexEntry => {
  if (!isNonEmptyString(record.id)) {
    throw new Error('远程插件缺少标识');
  }
  if (!isNonEmptyString(record.name)) {
    throw new Error(`远程插件缺少名称：${record.id}`);
  }
  if (!isNonEmptyString(record.version)) {
    throw new Error(`远程插件缺少版本：${record.id}`);
  }
  if (typeof record.description !== 'string') {
    throw new Error(`远程插件缺少描述：${record.id}`);
  }
  if (!isNonEmptyString(record.author)) {
    throw new Error(`远程插件缺少作者：${record.id}`);
  }
  if (
    !Array.isArray(record.tags) ||
    record.tags.some((tag) => typeof tag !== 'string')
  ) {
    throw new Error(`远程插件标签格式非法：${record.id}`);
  }
  if (record.homepage !== undefined && !isHttpsUrl(record.homepage)) {
    throw new Error(`远程插件主页必须使用 HTTPS：${record.id}`);
  }
  if (!isMarketplaceChannel(record.channel)) {
    throw new Error(`远程插件渠道非法：${record.id}`);
  }
  if (record.revoked !== undefined && typeof record.revoked !== 'boolean') {
    throw new Error(`远程插件撤销标记非法：${record.id}`);
  }
  const origin = parseOrigin(record.origin);
  const entry: MarketplaceIndexEntry = {
    id: record.id,
    name: record.name,
    version: record.version,
    description: record.description,
    author: record.author,
    tags: [...record.tags],
    package: parsePackageRef(record.package, true),
    channel: record.channel,
  };
  if (typeof record.homepage === 'string') {
    entry.homepage = record.homepage;
  }
  if (typeof record.revoked === 'boolean') {
    entry.revoked = record.revoked;
  }
  if (origin !== undefined) {
    entry.origin = origin;
  }
  applyOptionalFields(entry, record);
  return entry;
};

/** 解析 v2 作者字段 */
const parseAuthorV2 = (
  record: Record<string, unknown>,
): { author: string; authorUrl?: string } => {
  const author = asRecord(record.author);
  if (author) {
    if (!isNonEmptyString(author.name)) {
      throw new Error('远程插件缺少作者');
    }
    const result: { author: string; authorUrl?: string } = {
      author: author.name,
    };
    if (author.url !== undefined) {
      if (!isHttpsUrl(author.url)) {
        throw new Error('远程插件作者主页必须使用 HTTPS');
      }
      result.authorUrl = author.url;
    }
    return result;
  }
  if (!isNonEmptyString(record.author)) {
    throw new Error('远程插件缺少作者');
  }
  return { author: record.author };
};

/** 解析 v2 条目 */
const parseV2Entry = (record: Record<string, unknown>): MarketplaceIndexEntry => {
  if (!isNonEmptyString(record.id)) {
    throw new Error('远程插件缺少标识');
  }
  if (!isNonEmptyString(record.version)) {
    throw new Error(`远程插件缺少版本：${record.id}`);
  }
  const listing = record.listing !== undefined ? parseListing(record.listing) : undefined;
  const listingText = listing ? defaultListingText(listing) : null;
  const name = listingText
    ? listingText.name
    : readOptionalString(record.name, 'name');
  const description = listingText
    ? listingText.description
    : record.description;
  if (!name) {
    throw new Error(`远程插件缺少名称：${record.id}`);
  }
  if (typeof description !== 'string') {
    throw new Error(`远程插件缺少描述：${record.id}`);
  }
  const { author, authorUrl } = parseAuthorV2(record);
  if (record.channel !== undefined && !isMarketplaceChannel(record.channel)) {
    throw new Error(`远程插件渠道非法：${record.id}`);
  }
  if (record.revoked !== undefined && typeof record.revoked !== 'boolean') {
    throw new Error(`远程插件撤销标记非法：${record.id}`);
  }
  const rootTags = readStringList(record.tags, 'tags', false);
  const entry: MarketplaceIndexEntry = {
    id: record.id,
    name,
    version: record.version,
    description,
    author,
    tags: rootTags.length > 0 ? rootTags : (listingText?.keywords ?? []),
    channel: isMarketplaceChannel(record.channel) ? record.channel : 'stable',
    origin: parseOrigin(record.origin) ?? 'community',
  };
  if (authorUrl) {
    entry.authorUrl = authorUrl;
  }
  const pkg = parsePackageRef(record.package, false);
  if (pkg) {
    entry.package = pkg;
  }
  if (listing) {
    entry.listing = listing;
  }
  const homepage = readOptionalString(record.homepage, 'homepage');
  if (homepage !== undefined) {
    entry.homepage = homepage;
  }
  if (typeof record.revoked === 'boolean') {
    entry.revoked = record.revoked;
  }
  applyOptionalFields(entry, record);
  return entry;
};

/** 解析远程索引条目 */
const parseEntry = (
  value: unknown,
  schemaVersion: 1 | 2,
): MarketplaceIndexEntry => {
  const record = asRecord(value);
  if (!record) {
    throw new Error('远程插件条目格式非法');
  }
  return schemaVersion === 1 ? parseV1Entry(record) : parseV2Entry(record);
};

/** 读取索引版本 */
const readSchemaVersion = (record: Record<string, unknown>): 1 | 2 => {
  if (record.schemaVersion === 1) {
    return 1;
  }
  if (record.version === 2 || record.schemaVersion === 2) {
    return 2;
  }
  throw new Error('远程索引版本不受支持');
};

/** 校验并解析远程索引 */
export const parseMarketplaceIndex = (
  value: unknown,
): MarketplaceIndexFile => {
  const record = asRecord(value);
  if (!record) {
    throw new Error('远程索引格式非法');
  }
  const schemaVersion = readSchemaVersion(record);
  if (!Array.isArray(record.plugins)) {
    throw new Error('远程索引缺少插件列表');
  }
  if (
    record.sequence !== undefined &&
    (typeof record.sequence !== 'number' ||
      !Number.isSafeInteger(record.sequence) ||
      record.sequence < 0)
  ) {
    throw new Error('远程索引序号非法');
  }
  const seen = new Set<string>();
  const plugins = record.plugins.map((item) => {
    const entry = parseEntry(item, schemaVersion);
    if (seen.has(entry.id)) {
      throw new Error(`远程索引存在重复插件：${entry.id}`);
    }
    seen.add(entry.id);
    return entry;
  });
  const file: MarketplaceIndexFile = { schemaVersion, plugins };
  if (typeof record.sequence === 'number') {
    file.sequence = record.sequence;
  }
  const generatedAt = readOptionalString(record.generatedAt, 'generatedAt');
  if (generatedAt !== undefined) {
    file.generatedAt = generatedAt;
  }
  return file;
};
