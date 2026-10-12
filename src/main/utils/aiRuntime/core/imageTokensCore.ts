/**
 * imageTokensCore — 按维度估算图片输入 token。
 *
 * 本地上下文计数与远端压缩拟合探测两侧必须以同一口径给同一张图计价，
 * 否则一侧认为未越窗、另一侧以越窗拒绝。本模块按 OpenAI Responses wire 的
 * 平铺规则计价（512px 平铺 + 每平铺 170 token + 基础 85 + ×1.2 乘数），
 * 对已下采样（默认 ≤1568px）的其它 provider 亦是接近的上界估计。
 * 未知尺寸（不可解码数据 / 远程 URL / provider file id）按该细节档的满预算计。
 */

/** 像素尺寸 */
export interface ImageSize {
  width: number;
  height: number;
}

/** 图片细节档（undefined 视为 provider 默认 auto） */
export type ImageDetail = 'auto' | 'low' | 'high' | undefined;

/** 图片计价规则 */
export interface ImageTokenRule {
  // info 基础 token（无论平铺数）
  baseTokens: number;
  // info 每平铺单元 token
  tokensPerTile: number;
  // info 平铺单元像素边长
  tileSize: number;
  // info 先缩放到的最长边上限
  maxSide: number;
  // info 再缩放到的最短边目标
  shortSide: number;
  // info 平铺数上限（未知尺寸按此满预算）
  maxTiles: number;
  // info 计费乘数
  multiplier: number;
  // info low 档固定 token
  lowTokens: number;
}

/** 默认规则（镜像 OpenAI Responses wire 的图片平铺计费） */
export const DEFAULT_IMAGE_TOKEN_RULE: ImageTokenRule = {
  baseTokens: 85,
  tokensPerTile: 170,
  tileSize: 512,
  maxSide: 2048,
  shortSide: 768,
  maxTiles: 16,
  multiplier: 1.2,
  lowTokens: 85,
};

// info 未知尺寸：大于任一细节档的像素上界，从而按满平铺预算计
const UNKNOWN_SIZE: ImageSize = { width: 65_535, height: 65_535 };

// info 缩放：先限制最长边，再把最短边放大到目标（不改变宽高比）
function scaleToFit(size: ImageSize, rule: ImageTokenRule): ImageSize {
  let { width, height } = size;
  const longest = Math.max(width, height);
  if (longest > rule.maxSide) {
    const factor = rule.maxSide / longest;
    width = Math.round(width * factor);
    height = Math.round(height * factor);
  }
  const shortest = Math.min(width, height);
  if (shortest > 0 && shortest < rule.shortSide) {
    const factor = rule.shortSide / shortest;
    width = Math.round(width * factor);
    height = Math.round(height * factor);
  }
  return { width, height };
}

/**
 * 单张图片的估算输入 token。未知尺寸（不可解码 / 远程 URL / file id）按细节档满预算计。
 */
export function estimateImageTokens(
  size: ImageSize | null | undefined,
  detail?: ImageDetail,
  rule: ImageTokenRule = DEFAULT_IMAGE_TOKEN_RULE,
): number {
  if (detail === 'low') return rule.lowTokens;
  const usable = size && size.width > 0 && size.height > 0 ? size : UNKNOWN_SIZE;
  const scaled = scaleToFit(usable, rule);
  const tiles = Math.min(
    rule.maxTiles,
    Math.ceil(scaled.width / rule.tileSize) * Math.ceil(scaled.height / rule.tileSize),
  );
  return Math.ceil((rule.baseTokens + rule.tokensPerTile * tiles) * rule.multiplier);
}

// info 够到达典型 EXIF/ICC 段之后的 JPEG SOF 标记；PNG/GIF/WebP 仅需前 30 字节。取 4 的倍数以匹配 base64
const HEADER_BASE64_CHARS = 4 * Math.ceil((64 * 1024) / 3);

// info 从 PNG 头解析尺寸（IHDR 位于偏移 16）
function pngSize(buffer: Buffer): ImageSize | null {
  if (buffer.length < 24 || buffer.readUInt32BE(0) !== 0x89504e47) return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

// info 从 GIF 头解析尺寸（逻辑屏幕宽高）
function gifSize(buffer: Buffer): ImageSize | null {
  if (buffer.length < 10 || buffer.toString('ascii', 0, 3) !== 'GIF') return null;
  return { width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) };
}

// info 从 JPEG 头扫描 SOF 标记解析尺寸
function jpegSize(buffer: Buffer): ImageSize | null {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset++;
      continue;
    }
    const marker = buffer[offset + 1];
    // info SOF0-SOF15（排除 DHT/JPG/DAC）
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return {
        width: buffer.readUInt16BE(offset + 7),
        height: buffer.readUInt16BE(offset + 5),
      };
    }
    const length = buffer.readUInt16BE(offset + 2);
    if (length <= 0) return null;
    offset += 2 + length;
  }
  return null;
}

// info 从 WebP 头解析尺寸（VP8 / VP8L / VP8X）
function webpSize(buffer: Buffer): ImageSize | null {
  if (
    buffer.length < 30 ||
    buffer.toString('ascii', 0, 4) !== 'RIFF' ||
    buffer.toString('ascii', 8, 12) !== 'WEBP'
  ) {
    return null;
  }
  const fourcc = buffer.toString('ascii', 12, 16);
  if (fourcc === 'VP8X') {
    const width = 1 + buffer.readUIntLE(24, 3);
    const height = 1 + buffer.readUIntLE(27, 3);
    return { width, height };
  }
  if (fourcc === 'VP8 ') {
    return { width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff };
  }
  if (fourcc === 'VP8L') {
    const bits = buffer.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  return null;
}

/**
 * 从 base64 图片数据的头部解析像素尺寸，无法识别返回 null。
 * 仅解码头部（≤64KB）以覆盖带 EXIF/ICC 段的 JPEG。
 */
export function base64ImageSize(base64: string): ImageSize | null {
  if (base64.length === 0) return null;
  const header = Buffer.from(base64.slice(0, HEADER_BASE64_CHARS), 'base64');
  return (
    pngSize(header) ?? gifSize(header) ?? jpegSize(header) ?? webpSize(header) ?? null
  );
}

/** `data:<mime>;base64,` URL 的像素尺寸，非此类 URL 返回 null */
export function dataUrlImageSize(url: string): ImageSize | null {
  if (!url.startsWith('data:')) return null;
  const comma = url.indexOf(',');
  if (comma < 0 || !url.slice(0, comma).endsWith(';base64')) return null;
  return base64ImageSize(url.slice(comma + 1));
}

/** 对内存中图片块计价（{@link estimateImageTokens} 便捷入口） */
export function estimateImageContentTokens(
  image: { data: string; detail?: ImageDetail },
  rule: ImageTokenRule = DEFAULT_IMAGE_TOKEN_RULE,
): number {
  return estimateImageTokens(base64ImageSize(image.data), image.detail, rule);
}
