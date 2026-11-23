import type {
  MarketplaceChannel,
  MarketplaceEngines,
  MarketplaceListing,
  MarketplaceLocalization,
  MarketplacePackageRef,
} from './types';

/** 判断是否为对象 */
export const asRecord = (
  value: unknown,
): Record<string, unknown> | null => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
};

/** 判断是否为非空字符串 */
export const isNonEmptyString = (value: unknown): value is string =>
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

/** 读取可选字符串 */
export const readOptionalString = (
  value: unknown,
  field: string,
): string | undefined => {
  if (value === undefined) {
    return undefined;
  }
  if (!isNonEmptyString(value)) {
    throw new Error(`远程插件字段 ${field} 必须为非空字符串`);
  }
  return value;
};

/** 读取字符串数组 */
export const readStringList = (
  value: unknown,
  field: string,
  required: boolean,
): string[] => {
  if (value === undefined) {
    if (required) {
      throw new Error(`远程插件缺少 ${field}`);
    }
    return [];
  }
  if (!Array.isArray(value) || value.some((item) => !isNonEmptyString(item))) {
    throw new Error(`远程插件字段 ${field} 必须为字符串数组`);
  }
  return value.map((item) => (item as string).trim());
};

/** 解析远程包引用 */
export const parsePackageRef = (
  value: unknown,
  required: boolean,
): MarketplacePackageRef | undefined => {
  if (value === undefined) {
    if (required) {
      throw new Error('远程插件缺少插件包');
    }
    return undefined;
  }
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
  const ref: MarketplacePackageRef = {
    url: record.url,
    sha256: record.sha256.toLowerCase(),
    size: record.size,
  };
  if (record.signature !== undefined) {
    if (!isNonEmptyString(record.signature)) {
      throw new Error('远程插件包签名格式非法');
    }
    ref.signature = record.signature;
  }
  return ref;
};

/** 解析引擎约束，仅接受 Yuna 自有引擎标识 */
export const parseEngines = (value: unknown): MarketplaceEngines | undefined => {
  if (value === undefined) {
    return undefined;
  }
  const record = asRecord(value);
  if (!record) {
    throw new Error('远程插件 engines 必须为对象');
  }
  Object.keys(record).forEach((key) => {
    if (key !== 'yuna') {
      throw new Error(
        `远程插件仅支持 Yuna 自有生态：engines 不得声明 ${key}`,
      );
    }
  });
  if (!Object.prototype.hasOwnProperty.call(record, 'yuna')) {
    throw new Error('远程插件仅支持 Yuna 自有生态：engines 必须声明 yuna');
  }
  if (!isNonEmptyString(record.yuna)) {
    throw new Error('远程插件 engines.yuna 范围必须为非空字符串');
  }
  return { yuna: record.yuna };
};

/** 解析单语言文案 */
const parseLocalization = (
  locale: string,
  value: unknown,
): MarketplaceLocalization => {
  const record = asRecord(value);
  if (!record) {
    throw new Error(`远程插件文案不是对象：${locale}`);
  }
  const localization: MarketplaceLocalization = {};
  if (record.name !== undefined) {
    if (!isNonEmptyString(record.name)) {
      throw new Error(`远程插件名称非法：${locale}`);
    }
    localization.name = record.name;
  }
  if (record.description !== undefined) {
    if (typeof record.description !== 'string') {
      throw new Error(`远程插件描述非法：${locale}`);
    }
    localization.description = record.description;
  }
  if (record.features !== undefined) {
    localization.features = readStringList(
      record.features,
      'listing.features',
      false,
    );
  }
  if (record.keywords !== undefined) {
    localization.keywords = readStringList(
      record.keywords,
      'listing.keywords',
      false,
    );
  }
  return localization;
};

/** 解析多语言文案 */
export const parseListing = (value: unknown): MarketplaceListing => {
  const record = asRecord(value);
  if (!record) {
    throw new Error('远程插件 listing 必须为对象');
  }
  if (!isNonEmptyString(record.defaultLocale)) {
    throw new Error('远程插件 listing 缺少默认语言');
  }
  const localizations = asRecord(record.localizations);
  if (!localizations) {
    throw new Error('远程插件 listing 缺少语言文案');
  }
  const parsed: Record<string, MarketplaceLocalization> = {};
  Object.entries(localizations).forEach(([locale, item]) => {
    if (!isNonEmptyString(locale)) {
      throw new Error('远程插件语言标识非法');
    }
    parsed[locale] = parseLocalization(locale, item);
  });
  const defaultLocale = record.defaultLocale;
  const fallback = parsed[defaultLocale];
  if (!fallback || !fallback.name || fallback.description === undefined) {
    throw new Error(`远程插件默认语言缺少名称或描述：${defaultLocale}`);
  }
  return { defaultLocale, localizations: parsed };
};

/** 解析默认语言名称与描述 */
export const defaultListingText = (
  listing: MarketplaceListing,
): { name: string; description: string; keywords: string[] } => {
  const fallback = listing.localizations[listing.defaultLocale];
  return {
    name: fallback?.name ?? '',
    description: fallback?.description ?? '',
    keywords: fallback?.keywords ?? [],
  };
};

/** 生成语言候选列表 */
const localeCandidates = (
  listing: MarketplaceListing,
  requested: string,
): string[] => {
  const candidates: string[] = [];
  const add = (value: string | undefined): void => {
    if (value && !candidates.includes(value)) {
      candidates.push(value);
    }
  };
  const normalized = requested.trim().replace(/_/g, '-');
  add(normalized);
  const parts = normalized.split('-');
  while (parts.length > 1) {
    parts.pop();
    add(parts.join('-'));
  }
  add(listing.defaultLocale);
  return candidates;
};

/** 按语言解析市场文案 */
export const resolveListing = (
  listing: MarketplaceListing,
  requestedLocale: string,
): { name: string; description: string; features: string[]; keywords: string[] } => {
  const fallback = listing.localizations[listing.defaultLocale];
  const resolve = (
    field: keyof MarketplaceLocalization,
  ): unknown => {
    for (const candidate of localeCandidates(listing, requestedLocale)) {
      const localization = listing.localizations[candidate];
      if (localization && localization[field] !== undefined) {
        return localization[field];
      }
    }
    return fallback?.[field];
  };
  return {
    name: typeof resolve('name') === 'string' ? (resolve('name') as string) : '',
    description:
      typeof resolve('description') === 'string'
        ? (resolve('description') as string)
        : '',
    features: (resolve('features') as string[] | undefined) ?? [],
    keywords: (resolve('keywords') as string[] | undefined) ?? [],
  };
};
