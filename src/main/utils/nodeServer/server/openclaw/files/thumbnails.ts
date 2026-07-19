import { nativeImage } from 'electron';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { stat } from 'node:fs/promises';
import { readFile } from 'node:fs/promises';
import type { LogicFuncProps } from '../../../router';
import type { AttachmentSourceRef } from '../../../../openclaw/shared/host-api/contract';
import { resolveOutgoingMediaAttachment } from '../../../../openclaw/services/attachment-access';

type ThumbnailRequestItem = {
  filePath?: string;
  gatewayUrl?: string;
  attachmentFileRef?: unknown;
  key?: unknown;
  mimeType: string;
};

/** 解析 Gateway 输出媒体 URL 对应的本地原始文件 */
async function resolveOutgoingMediaUrl(gatewayUrl: string): Promise<{ path: string; mimeType: string } | null> {
  try {
    const match = gatewayUrl.match(/\/api\/chat\/media\/outgoing\/[^/]+\/([^/]+)\//);
    if (!match?.[1]) return null;
    const attachmentId = decodeURIComponent(match[1]);
    if (!/^[A-Za-z0-9._-]+$/.test(attachmentId)) return null;
    const recordPath = join(homedir(), '.openclaw', 'media', 'outgoing', 'records', `${attachmentId}.json`);
    const raw = await readFile(recordPath, 'utf-8');
    const record = JSON.parse(raw) as { original?: { path?: string; contentType?: string } };
    const original = record.original;
    if (!original?.path) return null;
    return {
      path: original.path,
      mimeType: original.contentType || 'application/octet-stream',
    };
  } catch {
    return null;
  }
}

/** 生成图片缩略图（使用 Electron nativeImage） */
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

/** 批量生成文件缩略图 */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const { paths } = (requestBody.body || {}) as Record<string, unknown>;
  if (!Array.isArray(paths)) {
    return { success: false, error: '缺少 paths 参数' };
  }
  const results: Record<string, { preview: string | null; fileSize: number }> = {};
  for (const item of paths) {
    const { filePath, gatewayUrl, attachmentFileRef, key: itemKey, mimeType } = item as ThumbnailRequestItem;
    const key = itemKey || filePath || gatewayUrl || null;
    if (!key) continue;
    try {
      let resolved: { path: string; mimeType: string } | null = null;

      if (filePath && typeof filePath === 'string') {
        resolved = { path: filePath, mimeType: typeof mimeType === 'string' ? mimeType : 'application/octet-stream' };
      } else if (attachmentFileRef && typeof attachmentFileRef === 'object') {
        const ref = attachmentFileRef as AttachmentSourceRef;
        const attachment = await resolveOutgoingMediaAttachment(ref);
        if (attachment) {
          resolved = { path: attachment.path, mimeType: attachment.mimeType || (typeof mimeType === 'string' ? mimeType : 'application/octet-stream') };
        }
      } else if (gatewayUrl && typeof gatewayUrl === 'string') {
        resolved = await resolveOutgoingMediaUrl(gatewayUrl);
      }

      if (!resolved) {
        results[String(key)] = { preview: null, fileSize: 0 };
        continue;
      }
      const s = await stat(resolved.path);
      const resolvedMimeType = resolved.mimeType || (typeof mimeType === 'string' ? mimeType : 'application/octet-stream');
      const preview = resolvedMimeType?.startsWith('image/')
        ? await generateImagePreview(resolved.path, resolvedMimeType)
        : null;
      results[String(key)] = { preview, fileSize: s.size };
    } catch {
      results[String(key)] = { preview: null, fileSize: 0 };
    }
  }
  return results;
}