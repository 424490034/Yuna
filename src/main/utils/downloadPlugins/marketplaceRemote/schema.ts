import type {
  MarketplaceChannel,
  MarketplaceIndexEntry,
  MarketplaceIndexFile,
  MarketplacePackageRef,
  MarketplaceSource,
} from './types';

/** 判断是否为对象 */
const asRecord = (
  value: unknown,
): Record<string, unknown> | null => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
};

/** 判断是否为非空字符串 */
const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

/** 判断是否使用 HTTPS */
export const isHttpsUrl = (value: unknown): value is string => {
  if (!isNonEmptyString(value)) {
    return false;
  }
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
};

/** 判断是否为合法渠道 */
export const isMarketplaceChannel = (
  value: unknown,
): value is MarketplaceChannel => value === 'stable' || value === 'beta';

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

/** 解析远程包引用 */
const parsePackageRef = (value: unknown): MarketplacePackageRef => {
  const record = asRecord(value);
  if (!record || !isHttpsUrl(record.url)) {
    throw new Error('远程插件包地址必须使用 HTTPS');
  }
  if (
    typeof record.sha256 !== 'string' ||
    !/^[a-f0-9]{64}$/i.test(record.sha256)
  ) {
    throw new Error('远程插件包摘要格式非法');
  }
  if (
    typeof record.size !== 'number' ||
    !Number.isSafeInteger(record.size) ||
    record.size <= 0
  ) {
    throw new Error('远程插件包体积格式非法');
  }
  return {
    url: record.url,
    sha256: record.sha256.toLowerCase(),
    size: record.size,
  };
};

/** 解析远程索引条目 */
const parseEntry = (value: unknown): MarketplaceIndexEntry => {
  const record = asRecord(value);
  if (!record) {
    throw new Error('远程插件条目格式非法');
  }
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
  const entry: MarketplaceIndexEntry = {
    id: record.id,
    name: record.name,
    version: record.version,
    description: record.description,
    author: record.author,
    tags: [...record.tags],
    package: parsePackageRef(record.package),
    channel: record.channel,
  };
  if (typeof record.homepage === 'string') {
    entry.homepage = record.homepage;
  }
  if (typeof record.revoked === 'boolean') {
    entry.revoked = record.revoked;
  }
  return entry;
};

/** 校验并解析远程索引 */
export const parseMarketplaceIndex = (
  value: unknown,
): MarketplaceIndexFile => {
  const record = asRecord(value);
  if (!record || record.schemaVersion !== 1) {
    throw new Error('远程索引版本不受支持');
  }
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
    const entry = parseEntry(item);
    if (seen.has(entry.id)) {
      throw new Error(`远程索引存在重复插件：${entry.id}`);
    }
    seen.add(entry.id);
    return entry;
  });
  const file: MarketplaceIndexFile = { schemaVersion: 1, plugins };
  if (typeof record.sequence === 'number') {
    file.sequence = record.sequence;
  }
  return file;
};
