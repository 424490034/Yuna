import { nativeImage } from 'electron';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import crypto from 'node:crypto';
import type { LogicFuncProps } from '../../../router';
import { resolveClawXStagingDir } from '../../../../openclaw/services/attachment-access';
import { resolveOpenClawStateDir } from '../../../../openclaw/utils/paths';

/** MIME 类型到扩展名反向映射 */
const MIME_EXT_MAP: Record<string, string> = {
  'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif',
  'image/webp': '.webp', 'video/mp4': '.mp4', 'application/pdf': '.pdf',
};

function mimeToExt(mimeType: string): string {
  return MIME_EXT_MAP[mimeType] || '';
}

/** 生成图片预览（使用 Electron nativeImage） */
async function generateImagePreview(filePath: string, mimeType: string): Promise<string | null> {
  try {
    const img = nativeImage.createFromPath(filePath);
    if (img.isEmpty()) return null;
    const size = img.getSize();
    const maxDim = 512;
    if (size.width > maxDim || size.height > maxDim) {
      const resized = size.width >= size.height
        ? img.resize({ width: maxDim })
        : img.resize({ height: maxDim });
      return `data:image/png;base64,${resized.toPNG().toString('base64')}`;
    }
    const buf = await readFile(filePath);
    return `data:${mimeType};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

/** 暂存 Buffer 数据（将 base64 写入 outbound 目录） */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const { base64, fileName, mimeType } = (requestBody.body || {}) as Record<string, unknown>;
  if (typeof base64 !== 'string' || typeof fileName !== 'string') {
    return { success: false, error: '缺少 base64 或 fileName 参数' };
  }
  const outboundDir = resolveClawXStagingDir(resolveOpenClawStateDir());
  await mkdir(outboundDir, { recursive: true });
  const id = crypto.randomUUID();
  const ext = extname(fileName) || mimeToExt(mimeType as string);
  const stagedPath = join(outboundDir, `${id}${ext}`);
  const buffer = Buffer.from(base64, 'base64');
  await writeFile(stagedPath, buffer);
  const resolvedMime = (mimeType as string) || 'application/octet-stream';
  const preview = resolvedMime.startsWith('image/')
    ? await generateImagePreview(stagedPath, resolvedMime)
    : null;
  return {
    id,
    fileName,
    mimeType: resolvedMime,
    fileSize: buffer.length,
    stagedPath,
    preview,
  };
}
