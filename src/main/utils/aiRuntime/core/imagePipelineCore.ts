/**
 * imagePipelineCore — 统一图片管线对外入口（常量/类型/头部解析/能力探测/主体/叶编码）。
 *
 * 口径：本文件只做聚合与叶编码面，压缩收敛主体见 imageResizePipeline，
 * 编码择优见 imageEncodeCore，WebP 探测见 imageWebpSupportCore。
 */

import sharp from 'sharp';

export * from './imagePipelineTypes';
export * from './imageHeaderCore';
export * from './imageWebpSupportCore';
export { resizeImagePipeline } from './imageResizePipeline';

/**
 * 缩放坐标提示（模型按显示坐标取点时映射回原图坐标）。
 * 未缩放或尺寸缺失时返回 undefined（无提示）。
 * @param result 缩放结果
 */
export function formatDimensionNote(result: {
  wasResized: boolean;
  originalWidth: number;
  originalHeight: number;
  width: number;
  height: number;
}): string | undefined {
  if (!result.wasResized) {
    return undefined;
  }
  if (!result.originalWidth || !result.originalHeight || !result.width || !result.height) {
    return undefined;
  }
  if (result.width === result.originalWidth && result.height === result.originalHeight) {
    return undefined;
  }
  const scale = result.originalWidth / result.width;
  return `[Image: original ${result.originalWidth}x${result.originalHeight}, displayed at ${result.width}x${result.height}. Multiply coordinates by ${scale.toFixed(2)} to map to original image.]`;
}

/**
 * 单档等比缩放编码（调用方自持阶梯时的叶子编码面）：
 * 长边收敛到 maxSide 内、指定 JPEG 质量单次编码；
 * withoutEnlargement 时小图不放大会（与缩放工具 resize 语义一致）。
 * @param params buffer 源字节；maxSide 长边上限；quality JPEG 质量；withoutEnlargement 禁放大；preserveMetadata 保留元数据
 */
export async function resizeImageToSide(params: {
  buffer: Buffer;
  maxSide: number;
  quality: number;
  withoutEnlargement?: boolean;
  preserveMetadata?: boolean;
}): Promise<Buffer> {
  const { buffer, maxSide, quality, withoutEnlargement, preserveMetadata } = params;
  const pipeline = sharp(buffer).resize(maxSide, maxSide, {
    fit: 'inside',
    withoutEnlargement: withoutEnlargement !== false,
  });
  const withMetadata = preserveMetadata !== false ? pipeline.keepMetadata() : pipeline;
  return withMetadata
    .jpeg({ quality: Math.min(100, Math.max(1, Math.floor(quality))), mozjpeg: true })
    .toBuffer();
}
