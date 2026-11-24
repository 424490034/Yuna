/**
 * 下载地址查重工具
 * 用于判断任务已记录的地址是否与目标下载地址指向同一资源
 */

/**
 * 规范化下载地址用于比较
 * HTTP(S) 忽略片段标识；其余协议仅去除首尾空白
 * @param value 原始地址
 * @returns 规范化地址
 */
const normalizeDownloadUri = (value: string): string => {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed) {
    return '';
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      parsed.hash = '';
      return parsed.toString();
    }
    return trimmed;
  } catch {
    return trimmed;
  }
};

/**
 * 判断两个地址是否指向同一资源
 * @param storedUri 已记录的地址
 * @param targetUri 目标地址
 * @returns 是否相同
 */
export const isSameDownloadUri = (
  storedUri: string,
  targetUri: string,
): boolean => {
  const stored = normalizeDownloadUri(storedUri);
  const target = normalizeDownloadUri(targetUri);
  return stored.length > 0 && stored === target;
};

/**
 * 判断地址列表中是否命中目标地址
 * @param storedUris 已记录的地址列表
 * @param targetUri 目标地址
 * @returns 是否命中
 */
export const containsDownloadUri = (
  storedUris: readonly string[],
  targetUri: string,
): boolean =>
  storedUris.some((uri) => isSameDownloadUri(uri, targetUri));
