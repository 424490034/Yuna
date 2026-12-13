// info 面板上传图片 -> image_ref 附件部件（纯逻辑，供单测与桥接复用）

/** 用户消息图片引用部件（与渲染层 image_ref 契约一致） */
export interface ImageRefPart {
  kind: 'image_ref';
  relPath: string;
  mimeType: string;
  sizeBytes: number;
  width: number;
  height: number;
  sha256: string;
}

/**
 * 构造图片引用部件
 * @param input 附件相对路径、MIME、字节数与指纹
 * @returns image_ref 部件（宽高未知置 0，解析时回读图像）
 */
export function buildImageRefPart(input: {
  relPath: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
}): ImageRefPart {
  return {
    kind: 'image_ref',
    relPath: input.relPath,
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
    width: 0,
    height: 0,
    sha256: input.sha256,
  };
}
