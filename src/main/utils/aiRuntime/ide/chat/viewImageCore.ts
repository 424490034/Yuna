/**
 * viewImageCore — agent 图片查看纯核心（洋葱圈 Core 层）
 * 图片查看工具语义：扩展名/大小白名单校验 + base64 file-data 产出。
 * 纯函数无 IO：文件读取由 Service 层完成后喂入。
 */

/** 支持的图片扩展名 → IANA media type */
export const VIEW_IMAGE_MEDIA_TYPE_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
};

/** 图片大小上限（字节；上下文预算防御） */
export const VIEW_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

/** 解析扩展名（小写；无扩展名返回空串） */
export function imageExtensionOf(relPath: string): string {
  const idx = relPath.lastIndexOf('.');
  return idx < 0 ? '' : relPath.slice(idx + 1).toLowerCase();
}

/** 判定是否受支持的图片扩展名 */
export function isViewableImageExtension(relPath: string): boolean {
  return imageExtensionOf(relPath) in VIEW_IMAGE_MEDIA_TYPE_BY_EXT;
}

/**
 * 产出 ai-sdk 工具结果 content（file-data 多模态回注模型上下文）
 * @param base64 图片 base64（不含 data: 前缀）
 * @param overrides.displayMediaType 压缩重编码后的实际 media type（缺省与源扩展名一致）
 */
export function buildImageToolResultContent(
  relPath: string,
  base64: string,
  overrides?: { displayMediaType?: string },
): {
  type: 'content';
  value: Array<
    | { type: 'text'; text: string }
    | { type: 'file-data'; data: string; mediaType: string }
  >;
} {
  const ext = imageExtensionOf(relPath);
  const mediaType = VIEW_IMAGE_MEDIA_TYPE_BY_EXT[ext] ?? 'image/png';
  const displayMediaType = overrides?.displayMediaType ?? mediaType;
  // info 源格式与展示格式双标注：压缩重编码（PNG→JPEG 等）后仍可追溯源文件格式
  const sourceLabel = `图片 ${relPath}（${mediaType}）已加载到上下文。`;
  const text =
    displayMediaType !== mediaType
      ? `${sourceLabel}（displayed as ${displayMediaType}）`
      : sourceLabel;
  return {
    type: 'content',
    value: [
      { type: 'text', text },
      { type: 'file-data', data: base64, mediaType: displayMediaType },
    ],
  };
}
