/**
 * imageContentAddressCore — 图片内容寻址键纯核心
 * 键由字节哈希、格式与像素尺寸构成，跨路径同内容得到同一键；
 * 键不含任何文件路径或会话信息，可安全用作缓存文件名。
 */

/** 内容寻址键输入 */
export interface ImageContentAddressInput {
  /** 图片字节的 sha256（小写十六进制，64 位） */
  sha256: string;
  /** 规范 MIME 类型（如 image/png） */
  mimeType: string;
  /** 像素宽 */
  width: number;
  /** 像素高 */
  height: number;
}

/** MIME 子类型转键内格式段（仅保留小写字母与数字） */
function formatSegmentOf(mimeType: string): string {
  const subtype = mimeType.split('/')[1] ?? '';
  const cleaned = subtype.toLowerCase().replace(/[^a-z0-9]/g, '');
  return cleaned || 'image';
}

/** 尺寸归一为非负整数（异常值按 0 处理） */
function normalizeDimension(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

/**
 * 构建图片内容寻址键。
 * @param input 内容寻址输入
 * @returns 形如 `<sha256>-<format>-<width>x<height>` 的稳定键
 */
export function buildImageContentAddressKey(input: ImageContentAddressInput): string {
  const sha256 = input.sha256.trim().toLowerCase();
  // info 键直接落盘为文件名：哈希形状不合法时拒绝，防止路径注入
  if (!/^[0-9a-f]{64}$/.test(sha256)) {
    throw new TypeError('图片内容哈希必须是 64 位小写十六进制');
  }
  const format = formatSegmentOf(input.mimeType);
  const width = normalizeDimension(input.width);
  const height = normalizeDimension(input.height);
  return `${sha256}-${format}-${width}x${height}`;
}
