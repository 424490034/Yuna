import { nativeImage } from 'electron';
import { copyFile, mkdir, stat, readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import crypto from 'node:crypto';
import type { LogicFuncProps } from '../../../router';
import { resolveClawXStagingDir } from '../../../../openclaw/services/attachment-access';
import { resolveOpenClawStateDir } from '../../../../openclaw/utils/paths';

/** 目录 MIME 类型 */
const DIRECTORY_MIME_TYPE = 'application/x-directory';

/** MIME 类型映射表 */
const EXT_MIME_MAP: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.mp4': 'video/mp4',
  '.pdf': 'application/pdf', '.txt': 'text/plain', '.md': 'text/markdown',
};

function getMimeType(ext: string): string {
  return EXT_MIME_MAP[ext.toLowerCase()] || 'application/octet-stream';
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

/** 暂存文件路径（复制到 outbound 目录并生成预览） */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const { filePaths } = (requestBody.body || {}) as Record<string, unknown>;
  if (!Array.isArray(filePaths)) {
    return { success: false, error: '缺少 filePaths 参数' };
  }
  const outboundDir = resolveClawXStagingDir(resolveOpenClawStateDir());
  await mkdir(outboundDir, { recursive: true });
  const results = [];
  for (const filePath of filePaths) {
    const id = crypto.randomUUID();
    const sourcePath = String(filePath);
    const fileName = sourcePath.split(/[\\/]/).pop() || 'file';
    const sourceStat = await stat(sourcePath);

    if (sourceStat.isDirectory()) {
      results.push({
        id,
        fileName,
        mimeType: DIRECTORY_MIME_TYPE,
        fileSize: 0,
        stagedPath: sourcePath,
        preview: null,
      });
      continue;
    }

    const ext = extname(sourcePath);
    const stagedPath = join(outboundDir, `${id}${ext}`);
    await copyFile(sourcePath, stagedPath);
    const s = await stat(stagedPath);
    const mimeType = getMimeType(ext);
    const preview = mimeType.startsWith('image/')
      ? await generateImagePreview(stagedPath, mimeType)
      : null;
    results.push({ id, fileName, mimeType, fileSize: s.size, stagedPath, preview });
  }
  return results;
}
