// info composer 附件图片元数据探测：sharp 解析宽高 + node:crypto 计算 sha256
import path from 'node:path';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import { createLazyRequire } from '@deepseek-ai/dsh-lazy-require';
import type sharp from 'sharp';

/** 延迟加载 sharp：仅在实际探测图片元数据时初始化原生图像模块 */
const loadSharp = createLazyRequire<typeof sharp>('sharp', __filename);

/** 图片元数据探测结果（与渲染层 ComposerImageMeta 同构） */
export type ComposerImageMetaDto = {
  mimeType: string;
  sizeBytes: number;
  width: number;
  height: number;
  sha256: string;
};

/** 图片扩展名 → MIME 映射（与渲染层 IMAGE_EXT_TO_MIME 保持一致） */
const IMAGE_EXT_TO_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
};

/** 由扩展名推导 MIME（未知扩展返回 null） */
export function imageMimeFromExt(ext: string): string | null {
  const key = ext.replace(/^\./, '').toLowerCase();
  return IMAGE_EXT_TO_MIME[key] ?? null;
}

/** 判断路径/文件名是否为受支持的图片扩展名 */
export function isImagePath(relPath: string): boolean {
  const m = relPath.match(/\.([a-zA-Z0-9]+)$/);
  if (!m) {
    return false;
  }
  return imageMimeFromExt(m[1]) !== null;
}

/** 探测图片 Buffer 元数据（非图片/解析失败/缺宽高返回 null，整体不带 imageMeta） */
export async function probeImageMeta(
  buf: Buffer,
  relPath: string
): Promise<ComposerImageMetaDto | null> {
  if (!isImagePath(relPath)) {
    return null;
  }
  try {
    const meta = await loadSharp()(buf).metadata();
    if (!meta.width || !meta.height) {
      return null;
    }
    const ext = path.extname(relPath).slice(1).toLowerCase();
    const mimeType = imageMimeFromExt(ext) ?? 'application/octet-stream';
    const sha256 = createHash('sha256').update(buf).digest('hex');
    return { mimeType, sizeBytes: buf.length, width: meta.width, height: meta.height, sha256 };
  } catch {
    return null;
  }
}

/** 从磁盘图片文件探测元数据（读取失败/非图片返回 null；mime 按来源扩展名推导） */
export async function probeImageMetaFromPath(
  absPath: string,
  relPath: string
): Promise<ComposerImageMetaDto | null> {
  try {
    const buf = await fs.readFile(absPath);
    return await probeImageMeta(buf, relPath || path.basename(absPath));
  } catch {
    return null;
  }
}
