import { createHash } from 'node:crypto';
import { normalizeTrackerUrl } from './selector';
import type { TrackerSource } from './types';

/**
 * 将 URL 列表转换为来源模型
 * @param catalog 内置目录
 * @param current 当前来源
 * @param urls URL 列表
 * @returns 来源列表
 */
export const applySourceUrls = (
  catalog: TrackerSource[],
  current: TrackerSource[],
  urls: string[],
): TrackerSource[] => {
  const normalized = urls
    .map((url) => normalizeTrackerUrl(url))
    .filter((url): url is string => url !== null && /^https?:/i.test(url));
  const seen = new Set(normalized);
  const known = new Map(
    [...catalog, ...current].map((source) => [source.url, source]),
  );
  const result = catalog.map((source) => ({
    ...source,
    enabled: seen.has(source.url),
  }));
  for (const url of seen) {
    if (result.some((source) => source.url === url)) {
      continue;
    }
    const existing = known.get(url);
    result.push({
      id:
        existing?.id ??
        `custom-${createHash('sha1').update(url).digest('hex').slice(0, 10)}`,
      label: existing?.label ?? url,
      url,
      builtin: false,
      enabled: true,
      cdn: existing?.cdn ?? url.includes('cdn.jsdelivr.net'),
    });
  }
  return result;
};
