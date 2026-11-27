/**
 * imageResizePipeline — 统一图片压缩/转码主体（有界尺寸质量 + WebP 可回退）。
 *
 * 口径：
 * - 快路径：尺寸已达标且体积在预算内直接返回原字节，避免已压缩图片二次劣化；
 * - 收敛：首轮多格式择优 → 质量阶梯 → 尺寸×质量交叉阶梯 → 仍超限交付最小变体；
 * - 元数据：重编码默认保留 EXIF/ICC/XMP，避免压缩丢失色彩与元数据语义；
 * - WebP：仅在运行环境可编码时参与择优，不支持或失败回退 JPEG/PNG 并附提示；
 * - 解码探针：交付前全量解码校验，失败回退原图；
 * - decodeFailed：输入无法解码时保留原图原样交付（不静默丢弃）。
 */

import sharp from 'sharp';
import {
  IMAGE_QUALITY_STEPS,
  IMAGE_SCALE_STEPS,
  MIN_ENCODED_EDGE,
  type ImagePipelineDeps,
  type ImagePipelineOptions,
  type ImagePipelineResult,
  type WebpFallbackReason,
} from './imagePipelineTypes';
import { isWebPBuffer, readImageHeaderDimensions } from './imageHeaderCore';
import {
  detectWebpEncodingSupport,
  isWebpEncodingSupported,
  webpFallbackNotice,
} from './imageWebpSupportCore';
import { encodeLossyCandidates, type EncodedCandidate, resolveTargetSize } from './imageEncodeCore';
import { isDecodableWithSharp, resolveOptions } from './imagePipelineOptionsCore';

/**
 * 统一图片压缩管线。
 * @param img 原始图片字节
 * @param options 管线可选项
 * @param deps 可注入依赖（缺省使用真实 sharp 能力探测与解码探针）
 */
export async function resizeImagePipeline(
  img: Buffer,
  options?: ImagePipelineOptions,
  deps?: ImagePipelineDeps,
): Promise<ImagePipelineResult> {
  const opts = resolveOptions(options);
  const webpProbe = deps?.webpFormat;
  const webpEnvSupported = webpProbe
    ? isWebpEncodingSupported(webpProbe)
    : detectWebpEncodingSupport();
  const isDecodable = deps?.isDecodable ?? isDecodableWithSharp;
  const header = readImageHeaderDimensions(img);

  try {
    const meta = await sharp(img).metadata();
    const sourceMime =
      meta.format === 'png' || meta.format === 'jpeg' || meta.format === 'webp' || meta.format === 'gif'
        ? `image/${meta.format}`
        : (opts.sourceMimeType ?? 'application/octet-stream');
    const originalWidth = meta.width ?? 0;
    const originalHeight = meta.height ?? 0;
    if (originalWidth <= 0 || originalHeight <= 0) {
      throw new Error('imageResizePipeline: missing dimensions');
    }

    // info 快路径：尺寸达标且体积在预算内直接返回原字节；有损源阈值更宽松，避免二次劣化
    const minDimension = Math.min(opts.minDimension, opts.maxWidth, opts.maxHeight);
    const sourceIsLossy = meta.format === 'jpeg' || meta.format === 'webp';
    const skipThreshold = sourceIsLossy ? opts.maxBytes : opts.maxBytes / 4;
    const withinDimensions =
      originalWidth >= minDimension &&
      originalHeight >= minDimension &&
      originalWidth <= opts.maxWidth &&
      originalHeight <= opts.maxHeight;
    const violatesWebpContract = opts.excludeWebP && sourceMime === 'image/webp';
    if (withinDimensions && img.length <= skipThreshold && !violatesWebpContract) {
      return {
        buffer: img,
        mimeType: sourceMime,
        originalWidth,
        originalHeight,
        width: originalWidth,
        height: originalHeight,
        wasResized: false,
        decodeVerified: true,
      };
    }

    const target = resolveTargetSize({ originalWidth, originalHeight, options: opts, minDimension });
    const hasAlpha = meta.hasAlpha === true;
    const allowJpeg = !hasAlpha;
    const webpWanted = !opts.excludeWebP;
    let webpUsable = webpWanted && webpEnvSupported;
    let fallbackReason: WebpFallbackReason | undefined =
      webpWanted && !webpEnvSupported ? 'unsupported' : undefined;

    /** 原图回退结果（输出探测失败或解码失败时交付原字节） */
    const originalFallback = (notice?: string, decodeFailed = false): ImagePipelineResult => ({
      buffer: img,
      mimeType: sourceMime,
      originalWidth,
      originalHeight,
      width: originalWidth,
      height: originalHeight,
      wasResized: false,
      decodeVerified: false,
      ...(decodeFailed ? { decodeFailed: true } : {}),
      ...(notice ? { notice } : {}),
    });

    /** 交付前执行解码探针，失败回退原图 */
    const deliver = async (
      candidate: EncodedCandidate,
      width: number,
      height: number,
    ): Promise<ImagePipelineResult> => {
      if (!(await isDecodable(candidate.buffer))) {
        return originalFallback('输出解码校验失败，已回退原图');
      }
      const notice = fallbackReason
        ? webpFallbackNotice(fallbackReason, candidate.mimeType)
        : undefined;
      return {
        buffer: candidate.buffer,
        mimeType: candidate.mimeType,
        originalWidth,
        originalHeight,
        width,
        height,
        wasResized: true,
        decodeVerified: true,
        ...(fallbackReason ? { webpFallback: fallbackReason } : {}),
        ...(notice ? { notice } : {}),
      };
    };

    // info 首轮：目标尺寸多格式编码取最小
    const first = await encodeLossyCandidates({
      source: img,
      width: target.width,
      height: target.height,
      quality: opts.jpegQuality,
      options: opts,
      allowJpeg,
      webpSupported: webpUsable,
    });
    if (first.webpFailed) {
      fallbackReason = 'encode_failed';
      webpUsable = false;
    }
    let best = first.best;
    if (best.buffer.length <= opts.maxBytes) {
      return deliver(best, target.width, target.height);
    }

    // info 无损中间产物：携带元数据，供质量/尺寸阶梯复用，避免反复解码原图
    const intermediate = sharp(img).resize(target.width, target.height, { fit: 'inside' });
    const losslessIntermediate = await (opts.preserveMetadata
      ? intermediate.keepMetadata()
      : intermediate
    )
      .png({ compressionLevel: 0 })
      .toBuffer();

    // info 质量阶梯：目标尺寸不变，逐档降质
    for (const quality of IMAGE_QUALITY_STEPS) {
      const encoded = await encodeLossyCandidates({
        source: losslessIntermediate,
        width: target.width,
        height: target.height,
        quality,
        options: opts,
        allowJpeg,
        webpSupported: webpUsable,
      });
      if (encoded.webpFailed) {
        fallbackReason = 'encode_failed';
        webpUsable = false;
      }
      best = encoded.best;
      if (best.buffer.length <= opts.maxBytes) {
        return deliver(best, target.width, target.height);
      }
    }

    // info 尺寸×质量交叉阶梯：逐档缩尺寸后在每档内走完整质量阶梯
    let finalWidth = target.width;
    let finalHeight = target.height;
    for (const scale of IMAGE_SCALE_STEPS) {
      const width = Math.round(target.width * scale);
      const height = Math.round(target.height * scale);
      if (width < MIN_ENCODED_EDGE || height < MIN_ENCODED_EDGE) {
        break;
      }
      finalWidth = width;
      finalHeight = height;
      for (const quality of IMAGE_QUALITY_STEPS) {
        const encoded = await encodeLossyCandidates({
          source: losslessIntermediate,
          width,
          height,
          quality,
          options: opts,
          allowJpeg,
          webpSupported: webpUsable,
        });
        if (encoded.webpFailed) {
          fallbackReason = 'encode_failed';
          webpUsable = false;
        }
        best = encoded.best;
        if (best.buffer.length <= opts.maxBytes) {
          return deliver(best, finalWidth, finalHeight);
        }
      }
    }

    // info 最后手段：交付阶梯产出的最小变体（仍执行解码探针）
    return deliver(best, finalWidth, finalHeight);
  } catch (error) {
    // info excludeWebP 契约保护：源可能是 WebP 且无法重编码时显式报错
    const fallbackMime = opts.sourceMimeType ?? header?.mimeType ?? 'application/octet-stream';
    if (opts.excludeWebP && (isWebPBuffer(img) || fallbackMime === 'image/webp')) {
      throw error instanceof Error ? error : new Error('imageResizePipeline: webp re-encode failed');
    }
    return {
      buffer: img,
      mimeType: fallbackMime,
      originalWidth: header?.width ?? 0,
      originalHeight: header?.height ?? 0,
      width: header?.width ?? 0,
      height: header?.height ?? 0,
      wasResized: false,
      decodeFailed: true,
      decodeVerified: false,
    };
  }
}
