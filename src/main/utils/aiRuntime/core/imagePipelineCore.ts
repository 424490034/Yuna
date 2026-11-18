/**
 * imagePipelineCore — aiRuntime 统一图片管线（A12：压缩降阶 + 不可解码占位）
 *
 * 口径（蓝本 image-resize.ts / image-loading.ts 等价移植，编解码经 sharp 承载）：
 * - 目标体积 500KB（1568px 降阶后 provider 5MB 单图上限不再构成约束）；
 * - minDimension 200：视觉后端把图块按固定 patch 平铺（Anthropic 28px），
 *   低于 patch 的退化图（如空渲染产出的 1x1 PNG）会被 400 拒绝并毒化整轮请求，
 *   短边不足 200 的输入等比放大（永不拉伸变形）；
 * - 长边 1568px 上限（provider 内部视觉处理阈值）；
 * - 双阶梯收敛：质量阶梯 [70,60,50,40] × 尺寸阶梯 [1.0,0.75,0.5,0.35,0.25]，
 *   先降质量、后缩尺寸、再交叉，仍超限交付产出的最小变体；
 * - decodeFailed 尽力交付：解码失败的图保留原图原样返回（不静默丢弃），
 *   尺寸信息从头部队列解析兜底；
 * - excludeWebP：不支持 WebP 解码的后端（本地推理 STB 族）强制输出非 WebP，
 *   不可解码的 WebP 源显式报错而非静默回传原字节；
 * - 不支持类型显式占位：WebP 无法为该模型解码时以固定文案替换图片块（占位非消失）。
 *
 * 与项目既有链路的边界：
 * - imagePreprocessCore（发送前 2048px/4MB 六轮降质）保持原职责不变；
 * - 本核心提供蓝本口径的双阶梯管线，供图片相关工具与后续统一收敛接入。
 */

import sharp from 'sharp';

/** 目标体积（字节）：500KB 激进压缩；1568px 降阶后 provider 5MB 单图上限不再是约束 */
export const DEFAULT_MAX_BYTES = 500 * 1024;

/**
 * 短边最小值（px）：视觉后端把图块按固定 patch 平铺（Anthropic 28px）并拒绝
 * 退化 sub-patch 图（400「Could not process image」毒化整轮请求）。
 * 200px 是 provider 文档承认的最小有效尺寸（200x200 = 64 视觉 token）。
 */
export const DEFAULT_MIN_DIMENSION = 200;

/** 长边上限（px）：provider 内部视觉处理阈值 */
export const DEFAULT_MAX_WIDTH = 1568;
export const DEFAULT_MAX_HEIGHT = 1568;

/** 首轮 JPEG 质量（仅非透明图进入有损路径时使用） */
export const DEFAULT_JPEG_QUALITY = 80;

/** 质量阶梯：更紧的预算走更激进的降质步 */
export const IMAGE_QUALITY_STEPS: readonly number[] = [70, 60, 50, 40];

/** 尺寸阶梯：质量阶梯用尽后逐档缩尺寸 */
export const IMAGE_SCALE_STEPS: readonly number[] = [1.0, 0.75, 0.5, 0.35, 0.25];

/** 尺寸阶梯拒绝编码的最小边（低于此的变体不再产出） */
const MIN_ENCODED_EDGE = 100;

/** WebP 魔数（RIFF 容器 + WEBP 标识） */
const WEBP_MAGIC = 'RIFF';

/** 不支持 WebP 的模型收到的显式占位文案（图被换成显式文本而非凭空消失） */
export const WEBP_OMISSION_TEXT = '[image omitted: WebP could not be decoded for this model]';

/** 构造 WebP 占位文本块（与占位文案同源，调用方直接取 text 挂载） */
export function createWebpOmissionText(): string {
  return WEBP_OMISSION_TEXT;
}

/** 头部声明的图片尺寸与格式 */
export interface ImageHeaderDimensions {
  width: number;
  height: number;
  mimeType: string;
}

/** 读取大端 16 位整数 */
function readUint16BE(buffer: Buffer, offset: number): number {
  return (buffer[offset] << 8) | buffer[offset + 1];
}

/** 读取大端 32 位整数（无符号） */
function readUint32BE(buffer: Buffer, offset: number): number {
  return (
    ((buffer[offset] << 24) | (buffer[offset + 1] << 16) | (buffer[offset + 2] << 8) | buffer[offset + 3]) >>> 0
  );
}

/** 解析 PNG 头尺寸（IHDR 块；魔数与块类型校验失败返回 undefined） */
function readPngHeaderDimensions(buffer: Buffer): ImageHeaderDimensions | undefined {
  if (buffer.length < 24) return undefined;
  if (
    buffer[0] !== 0x89 ||
    buffer[1] !== 0x50 ||
    buffer[2] !== 0x4e ||
    buffer[3] !== 0x47 ||
    buffer[4] !== 0x0d ||
    buffer[5] !== 0x0a ||
    buffer[6] !== 0x1a ||
    buffer[7] !== 0x0a
  ) {
    return undefined;
  }
  if (readUint32BE(buffer, 8) !== 13) return undefined;
  if (buffer[12] !== 0x49 || buffer[13] !== 0x48 || buffer[14] !== 0x44 || buffer[15] !== 0x52) return undefined;
  const width = readUint32BE(buffer, 16);
  const height = readUint32BE(buffer, 20);
  if (width === 0 || height === 0) return undefined;
  return { width, height, mimeType: 'image/png' };
}

/** JPEG SOF 标记判定（帧头段携带尺寸信息） */
function isJpegStartOfFrame(marker: number): boolean {
  return (
    (marker >= 0xc0 && marker <= 0xc3) ||
    (marker >= 0xc5 && marker <= 0xc7) ||
    (marker >= 0xc9 && marker <= 0xcb) ||
    (marker >= 0xcd && marker <= 0xcf)
  );
}

/** 解析 JPEG 头尺寸（扫描段队列直到 SOF；SOS/EOI 前未命中返回 undefined） */
function readJpegHeaderDimensions(buffer: Buffer): ImageHeaderDimensions | undefined {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return undefined;
  let offset = 2;
  while (offset + 3 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    while (offset < buffer.length && buffer[offset] === 0xff) offset += 1;
    if (offset >= buffer.length) return undefined;
    const marker = buffer[offset];
    offset += 1;
    if (marker === 0xd9 || marker === 0xda) return undefined;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 1 >= buffer.length) return undefined;
    const segmentLength = readUint16BE(buffer, offset);
    if (segmentLength < 2) return undefined;
    if (isJpegStartOfFrame(marker)) {
      if (offset + 7 >= buffer.length) return undefined;
      const height = readUint16BE(buffer, offset + 3);
      const width = readUint16BE(buffer, offset + 5);
      if (width === 0 || height === 0) return undefined;
      return { width, height, mimeType: 'image/jpeg' };
    }
    offset += segmentLength;
  }
  return undefined;
}

/**
 * 不解码取头部声明的尺寸与格式（PNG/JPEG；其余字节返回 undefined）。
 * decodeFailed 兜底与快路径探测共用。
 * @param buffer 原始图片字节
 */
export function readImageHeaderDimensions(buffer: Buffer): ImageHeaderDimensions | undefined {
  return readPngHeaderDimensions(buffer) ?? readJpegHeaderDimensions(buffer);
}

/** 判定字节是否为 WebP（RIFF 容器 + WEBP 标识；供 excludeWebP 契约校验） */
export function isWebPBuffer(buffer: Buffer): boolean {
  return (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === WEBP_MAGIC &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  );
}

/** 管线可选项（缺省走蓝本默认值） */
export interface ImagePipelineOptions {
  /** 长边上限（px；缺省 1568） */
  maxWidth?: number;
  /** 短边方向上限（px；缺省 1568） */
  maxHeight?: number;
  /** 目标体积（字节；缺省 500KB） */
  maxBytes?: number;
  /** 首轮 JPEG 质量（缺省 80） */
  jpegQuality?: number;
  /** 短边最小值（px；缺省 200，退化图放大防 provider 400） */
  minDimension?: number;
  /** 排除 WebP 输出（不支持 WebP 解码的后端置 true） */
  excludeWebP?: boolean;
  /** 调用方 MIME 提示（decodeFailed 回退用） */
  sourceMimeType?: string;
}

/** 管线结果（尽力交付契约：decodeFailed=true 时 buffer 为原字节） */
export interface ImagePipelineResult {
  /** 输出字节（解码失败时为原始字节） */
  buffer: Buffer;
  /** 输出 MIME（解码失败时为提示 MIME 或 application/octet-stream） */
  mimeType: string;
  /** 原始宽（不可解析时为 0） */
  originalWidth: number;
  /** 原始高（不可解析时为 0） */
  originalHeight: number;
  /** 输出宽 */
  width: number;
  /** 输出高 */
  height: number;
  /** 是否经过重编码/缩放 */
  wasResized: boolean;
  /** 解码失败标记：true 时保留原图原样交付，不静默丢弃 */
  decodeFailed?: boolean;
}

/** 归一选项（缺省补齐） */
interface ResolvedOptions {
  maxWidth: number;
  maxHeight: number;
  maxBytes: number;
  jpegQuality: number;
  minDimension: number;
  excludeWebP: boolean;
  sourceMimeType?: string;
}

/** 解析生效选项（非法值回退默认） */
function resolveOptions(options?: ImagePipelineOptions): ResolvedOptions {
  const merged = {
    maxWidth: options?.maxWidth ?? DEFAULT_MAX_WIDTH,
    maxHeight: options?.maxHeight ?? DEFAULT_MAX_HEIGHT,
    maxBytes: options?.maxBytes ?? DEFAULT_MAX_BYTES,
    jpegQuality: options?.jpegQuality ?? DEFAULT_JPEG_QUALITY,
    minDimension: options?.minDimension ?? DEFAULT_MIN_DIMENSION,
    excludeWebP: options?.excludeWebP === true,
    sourceMimeType: options?.sourceMimeType,
  };
  merged.maxWidth = Math.max(1, Math.floor(merged.maxWidth));
  merged.maxHeight = Math.max(1, Math.floor(merged.maxHeight));
  merged.maxBytes = Math.max(1, Math.floor(merged.maxBytes));
  merged.jpegQuality = Math.min(100, Math.max(1, Math.floor(merged.jpegQuality)));
  merged.minDimension = Math.max(1, Math.floor(merged.minDimension));
  return merged;
}

/** 从候选中取最小字节者（多格式并行编码后的择优） */
function pickSmallest(
  candidates: Array<{ buffer: Buffer; mimeType: string }>,
): { buffer: Buffer; mimeType: string } {
  return candidates.reduce((best, c) => (c.buffer.length < best.buffer.length ? c : best));
}

/** 在边界内等比缩放目标尺寸（超限缩小，窄短边放大，永不变形） */
function resolveTargetSize(
  originalWidth: number,
  originalHeight: number,
  opts: ResolvedOptions,
  minDimension: number,
): { width: number; height: number } {
  let width = originalWidth;
  let height = originalHeight;
  if (width > opts.maxWidth) {
    height = Math.max(1, Math.round((height * opts.maxWidth) / width));
    width = opts.maxWidth;
  }
  if (height > opts.maxHeight) {
    width = Math.max(1, Math.round((width * opts.maxHeight) / height));
    height = opts.maxHeight;
  }
  if (width < minDimension || height < minDimension) {
    const shortEdge = Math.min(width, height);
    const upscale = Math.min(
      minDimension / shortEdge,
      opts.maxWidth / width,
      opts.maxHeight / height,
    );
    if (upscale > 1) {
      width = Math.min(opts.maxWidth, Math.round(width * upscale));
      height = Math.min(opts.maxHeight, Math.round(height * upscale));
    }
  }
  return { width, height };
}

/**
 * 在指定尺寸以 JPEG/WebP/PNG 编码并取最小者（有损路径；PNG 兜底保证总有产出）。
 * @param source 源字节（建议传入目标尺寸的无损 PNG 中间产物，避免重复缩放）
 */
async function encodeLossyCandidates(
  source: Buffer,
  width: number,
  height: number,
  quality: number,
  opts: ResolvedOptions,
  allowJpeg: boolean,
): Promise<{ buffer: Buffer; mimeType: string }> {
  const candidates: Array<{ buffer: Buffer; mimeType: string }> = [];
  const resized = sharp(source).resize(width, height, { fit: 'inside' });
  if (allowJpeg) {
    candidates.push({
      buffer: await resized
        .clone()
        .jpeg({ quality, mozjpeg: true })
        .toBuffer(),
      mimeType: 'image/jpeg',
    });
  }
  if (!opts.excludeWebP) {
    candidates.push({
      buffer: await resized.clone().webp({ quality }).toBuffer(),
      mimeType: 'image/webp',
    });
  }
  candidates.push({
    buffer: await resized.clone().png({ compressionLevel: 9 }).toBuffer(),
    mimeType: 'image/png',
  });
  return pickSmallest(candidates);
}

/**
 * 统一图片压缩管线：探测元数据 → 快路径（已达标不重编码）→ 目标尺寸收敛 →
 * 首轮多格式编码 → 质量阶梯 → 尺寸×质量交叉阶梯 → 仍超限交付最小变体；
 * 解码失败保留原图原样交付（decodeFailed 标记），绝不静默丢弃。
 * @param img 原始图片字节
 * @param options 管线可选项
 */
export async function resizeImagePipeline(
  img: Buffer,
  options?: ImagePipelineOptions,
): Promise<ImagePipelineResult> {
  const opts = resolveOptions(options);
  const getHeader = (): ImageHeaderDimensions | undefined => readImageHeaderDimensions(img);

  try {
    const meta = await sharp(img).metadata();
    const sourceMime =
      meta.format === 'png' || meta.format === 'jpeg' || meta.format === 'webp' || meta.format === 'gif'
        ? `image/${meta.format === 'jpeg' ? 'jpeg' : meta.format}`
        : (opts.sourceMimeType ?? 'application/octet-stream');
    const originalWidth = meta.width ?? 0;
    const originalHeight = meta.height ?? 0;
    if (originalWidth <= 0 || originalHeight <= 0) {
      throw new Error('imagePipelineCore: missing dimensions');
    }

    // info 快路径：尺寸与体积（1/4 预算）均已达标且不违反 WebP 排除契约时不重编码
    const comfortableSize = opts.maxBytes / 4;
    const minDimension = Math.min(opts.minDimension, opts.maxWidth, opts.maxHeight);
    if (
      originalWidth >= minDimension &&
      originalHeight >= minDimension &&
      originalWidth <= opts.maxWidth &&
      originalHeight <= opts.maxHeight &&
      img.length <= comfortableSize &&
      !(opts.excludeWebP && sourceMime === 'image/webp')
    ) {
      return {
        buffer: img,
        mimeType: sourceMime,
        originalWidth,
        originalHeight,
        width: originalWidth,
        height: originalHeight,
        wasResized: false,
      };
    }

    const target = resolveTargetSize(originalWidth, originalHeight, opts, minDimension);
    const hasAlpha = meta.hasAlpha === true;
    // info 有损格式不保留 alpha：透明图在不排除 WebP 时走 WebP（支持透明），
    // info 排除 WebP 的透明图仅走 PNG（只有尺寸阶梯可收敛）
    const allowJpeg = !hasAlpha;

    // info 首轮：目标尺寸多格式编码取最小
    let best = await encodeLossyCandidates(
      img,
      target.width,
      target.height,
      opts.jpegQuality,
      opts,
      allowJpeg,
    );
    if (best.buffer.length <= opts.maxBytes) {
      return {
        buffer: best.buffer,
        mimeType: best.mimeType,
        originalWidth,
        originalHeight,
        width: target.width,
        height: target.height,
        wasResized: true,
      };
    }

    // info 质量阶梯：目标尺寸不变，逐档降质
    const losslessIntermediate = await sharp(img)
      .resize(target.width, target.height, { fit: 'inside' })
      .png({ compressionLevel: 0 })
      .toBuffer();
    for (const quality of IMAGE_QUALITY_STEPS) {
      best = await encodeLossyCandidates(
        losslessIntermediate,
        target.width,
        target.height,
        quality,
        opts,
        allowJpeg,
      );
      if (best.buffer.length <= opts.maxBytes) {
        return {
          buffer: best.buffer,
          mimeType: best.mimeType,
          originalWidth,
          originalHeight,
          width: target.width,
          height: target.height,
          wasResized: true,
        };
      }
    }

    // info 尺寸×质量交叉阶梯：逐档缩尺寸后在每档内走完整质量阶梯
    let finalWidth = target.width;
    let finalHeight = target.height;
    for (const scale of IMAGE_SCALE_STEPS) {
      const width = Math.round(target.width * scale);
      const height = Math.round(target.height * scale);
      // info 变体尺寸低于编码下限时停止（更小尺寸只会更差）
      if (width < MIN_ENCODED_EDGE || height < MIN_ENCODED_EDGE) {
        break;
      }
      finalWidth = width;
      finalHeight = height;
      for (const quality of IMAGE_QUALITY_STEPS) {
        best = await encodeLossyCandidates(losslessIntermediate, width, height, quality, opts, allowJpeg);
        if (best.buffer.length <= opts.maxBytes) {
          return {
            buffer: best.buffer,
            mimeType: best.mimeType,
            originalWidth,
            originalHeight,
            width: finalWidth,
            height: finalHeight,
            wasResized: true,
          };
        }
      }
    }

    // info 最后手段：交付阶梯产出的最小变体（尽力交付，不失败）
    return {
      buffer: best.buffer,
      mimeType: best.mimeType,
      originalWidth,
      originalHeight,
      width: finalWidth,
      height: finalHeight,
      wasResized: true,
    };
  } catch (error) {
    // info excludeWebP 契约保护：源可能是 WebP 且无法重编码时显式报错，
    // info 静默回传原字节会让不支持 WebP 的后端收到不可解码载荷
    const header = getHeader();
    const fallbackMime = opts.sourceMimeType ?? header?.mimeType ?? 'application/octet-stream';
    if (opts.excludeWebP && (isWebPBuffer(img) || fallbackMime === 'image/webp')) {
      throw error instanceof Error ? error : new Error('imagePipelineCore: webp re-encode failed');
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
    };
  }
}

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
 * @param params buffer 源字节；maxSide 长边上限；quality JPEG 质量；withoutEnlargement 禁放大
 */
export async function resizeImageToSide(params: {
  buffer: Buffer;
  maxSide: number;
  quality: number;
  withoutEnlargement?: boolean;
}): Promise<Buffer> {
  const { buffer, maxSide, quality, withoutEnlargement } = params;
  return sharp(buffer)
    .resize(maxSide, maxSide, {
      fit: 'inside',
      withoutEnlargement: withoutEnlargement !== false,
    })
    .jpeg({ quality: Math.min(100, Math.max(1, Math.floor(quality))), mozjpeg: true })
    .toBuffer();
}
