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

/** HEIF 源文件大小上限（字节；解码前读源，解码输出另受上下文预算约束） */
export const VIEW_IMAGE_HEIF_MAX_SOURCE_BYTES = 64 * 1024 * 1024;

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
 * @param relPath 图片展示路径（决定 media type 与标注文案）
 * @param base64 图片 base64（不含 data: 前缀）
 * @param overrides.displayMediaType 压缩重编码后的实际 media type（缺省与源扩展名一致）
 */
/** 超限回退文本携带的机器可识别标记（文本管道透传侧据此识别「未内联」结果，避免误附问法指引） */
export const IMAGE_OVERSIZE_TEXT_MARKER = 'IMAGE_NOT_INLINED_OVERSIZE';

/** 图片工具结果 content 形状（多模态回注） */
export interface ImageToolResultContent {
  /** 固定 content 形状 */
  type: 'content';
  /** 文本标注 + file-data 载荷 */
  value: Array<
    | { type: 'text'; text: string }
    | { type: 'file-data'; data: string; mediaType: string }
  >;
  /** 图片实际来源文件的绝对路径（仅透传，不参与渲染） */
  mediaPath?: string;
  /** 结果对应的展示目标列表（仅透传，不参与渲染） */
  displayTargets?: string[];
}

export function buildImageToolResultContent(
  relPath: string,
  base64: string,
  overrides?: {
    /** 展示侧实际 MIME（重编码后可能与源格式不同） */
    displayMediaType?: string;
    /** 源文件 MIME（文件头识别或文档类型；缺省按扩展名） */
    sourceMediaType?: string;
    /** 图片实际来源文件的绝对路径（原样透传） */
    mediaPath?: string;
    /** 结果对应的展示目标列表（原样透传） */
    displayTargets?: string[];
  },
): ImageToolResultContent {
  const ext = imageExtensionOf(relPath);
  const mediaType =
    overrides?.sourceMediaType ?? VIEW_IMAGE_MEDIA_TYPE_BY_EXT[ext] ?? 'image/png';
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
    ...(overrides?.mediaPath !== undefined ? { mediaPath: overrides.mediaPath } : {}),
    ...(overrides?.displayTargets !== undefined
      ? { displayTargets: overrides.displayTargets }
      : {}),
  };
}

/** 图片读取超限回退文本（不内联时说明原因与出路；与 file-data 形状互斥的兜底形状） */
export function buildImageOversizeTextFallback(
  displayPath: string,
  actualBytes: number,
): string {
  return (
    `${IMAGE_OVERSIZE_TEXT_MARKER}: ` +
    `图片 ${displayPath} 过大（${actualBytes} 字节 > 上限 ${VIEW_IMAGE_MAX_BYTES} 字节），未内联到上下文。` +
    `请压缩图片后重试，或改用 ${displayPath}?q=<question> 让视觉模型回答具体问题。`
  );
}
