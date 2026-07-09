/**
 * 规范化搜索关键词
 * 去除空字符串和前后空格
 * @param keywords - 原始关键词列表
 * @returns 规范化后的关键词列表
 */
export function normalizeSearchKeywords(keywords: string[]): string[] {
  const normalized = keywords
    .map((k) => k.trim())
    .filter((k) => k.length > 0);

  if (normalized.length === 0) {
    throw new Error('At least one search keyword is required');
  }

  if (normalized.length > 20) {
    throw new Error('Web search supports at most 20 concurrent keywords');
  }

  return normalized;
}

/**
 * 规范化 URL 列表
 * 验证 URL 格式并标准化
 * @param urls - 原始 URL 列表
 * @returns 规范化后的 URL 列表
 */
export function normalizeFetchUrls(urls: string[]): string[] {
  const normalized = urls
    .map((u) => {
      let url = u.trim();
      if (!url.startsWith('http://') && !url.startsWith('https://')) {
        url = 'https://' + url;
      }
      return url;
    })
    .filter((u) => {
      try {
        new URL(u);
        return true;
      } catch {
        return false;
      }
    });

  if (normalized.length === 0) {
    throw new Error('At least one valid URL is required');
  }

  if (normalized.length > 20) {
    throw new Error('Web fetch supports at most 20 URLs per call');
  }

  return normalized;
}