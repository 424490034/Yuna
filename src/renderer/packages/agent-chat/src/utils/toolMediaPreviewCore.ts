/**
 * toolMediaPreviewCore — 工具卡片媒体路径推导纯核
 *
 * 口径：显式 mediaPath 优先；其次音视频工具入参；最后 speak 结果 filePath。
 */

import { isAbsoluteMediaPath, mediaAttachmentKind } from './mediaAttachmentCore';

/** 绝对音视频路径匹配（兼容 Windows 反斜杠与 POSIX 斜杠） */
const MEDIA_PATH_PATTERN =
  /(?:[A-Za-z]:[\\/]|(?<![\w.-])\/)[^\r\n`"'<>|]*?\.(?:wav|mp3|m4a|aac|ogg|oga|opus|flac|mp4|webm|mov|mkv|avi)\b/gi;

/** 从工具入参/结果推导可预览媒体路径 */
export function resolveToolMediaPath(input: {
  mediaPath?: string;
  name: string;
  args: Record<string, unknown>;
  result?: string;
}): string | undefined {
  if (input.mediaPath) {
    return input.mediaPath;
  }
  const argPath = input.args.path;
  if (typeof argPath === 'string' && mediaAttachmentKind(argPath) !== 'file') {
    return argPath;
  }
  if (input.name === 'speak' && typeof input.result === 'string') {
    try {
      const parsed = JSON.parse(input.result) as { filePath?: unknown };
      if (typeof parsed.filePath === 'string') {
        return parsed.filePath;
      }
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/** 从原始 Markdown 内容提取绝对音视频路径（避免渲染层反斜杠转义丢字符） */
export function extractMediaPathsFromContent(content: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const match of content.matchAll(MEDIA_PATH_PATTERN)) {
    const raw = match[0].trim().replace(/[。，,.;；]+$/, '');
    if (!isAbsoluteMediaPath(raw) || seen.has(raw)) {
      continue;
    }
    seen.add(raw);
    out.push(raw);
  }
  return out;
}
