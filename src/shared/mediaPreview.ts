/** 媒体预览类别 */
export type MediaPreviewKind = 'image' | 'audio' | 'video';

/** 支持的扩展名 → MIME（key 不含点号，统一小写） */
export const MEDIA_MIME_BY_EXT: Readonly<Record<string, string>> = {
  jpg: 'image/jpeg',
  jpe: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  bmp: 'image/bmp',
  gif: 'image/gif',
  ico: 'image/x-icon',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  mp4: 'video/mp4',
  webm: 'video/webm',
};

/** 扩展名类别表（与 MIME 表同一格式集合，避免两处漂移） */
export const MEDIA_KIND_BY_EXT: Readonly<Record<string, MediaPreviewKind>> = {
  jpg: 'image',
  jpe: 'image',
  jpeg: 'image',
  png: 'image',
  bmp: 'image',
  gif: 'image',
  ico: 'image',
  webp: 'image',
  avif: 'image',
  svg: 'image',
  mp3: 'audio',
  wav: 'audio',
  ogg: 'audio',
  oga: 'audio',
  mp4: 'video',
  webm: 'video',
};

/** 取小写扩展名（无扩展名返回空串） */
export function mediaExtensionOf(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  const base = normalized.slice(normalized.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  return dot >= 0 ? base.slice(dot + 1).toLowerCase() : '';
}

/** 按路径判断媒体预览类别（非支持格式返回 null） */
export function mediaPreviewKindFromPath(filePath: string): MediaPreviewKind | null {
  return MEDIA_KIND_BY_EXT[mediaExtensionOf(filePath)] ?? null;
}

/** 按路径返回浏览器可播放 MIME（非支持格式返回 null） */
export function mediaMimeForPath(filePath: string): string | null {
  return MEDIA_MIME_BY_EXT[mediaExtensionOf(filePath)] ?? null;
}
