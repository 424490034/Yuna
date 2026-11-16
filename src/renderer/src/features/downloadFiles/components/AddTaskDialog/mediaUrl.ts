/** 应用内媒体类型 */
export type MediaLinkKind = 'hls' | 'dash';

/**
 * 根据链接扩展名识别媒体类型
 * 仅识别 http/https 的 .m3u8 与 .mpd 清单
 * @param rawUrl 原始链接
 * @returns 媒体类型，无法识别时为 null
 */
export const resolveMediaKindFromUrl = (
  rawUrl: string,
): MediaLinkKind | null => {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return null;
  }
  const pathname = url.pathname.toLowerCase();
  if (pathname.endsWith('.m3u8')) {
    return 'hls';
  }
  if (pathname.endsWith('.mpd')) {
    return 'dash';
  }
  return null;
};

/**
 * 判断链接是否为应用内媒体清单
 * @param rawUrl 原始链接
 * @returns 是否为媒体链接
 */
export const isMediaLink = (rawUrl: string): boolean =>
  resolveMediaKindFromUrl(rawUrl) !== null;
