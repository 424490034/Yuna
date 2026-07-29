/**
 * 使用指定程序打开文件
 * 支持两种格式：{ filePath, handlerId }（旧版）和 { ref: AttachmentFileRef, handlerId }（新版）
 * handlerId 为 'default' 时使用系统默认
 */
import type { LogicFuncProps } from '../../../router';
import { shell } from 'electron';
import { attachmentOpenWithService } from '../../../../openclaw/services/attachment-open-with';
import { getAttachmentAccess } from '../instance';
import type { AttachmentFileRef } from '../../../../openclaw/shared/host-api/contract';

/** 使用指定程序打开文件 */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const body = requestBody.body || requestBody;
  const { filePath, handlerId, ref } = body as {
    filePath?: string;
    handlerId?: string;
    ref?: AttachmentFileRef;
  };

  let resolvedPath: string | null = null;

  if (filePath && typeof filePath === 'string') {
    resolvedPath = filePath;
  } else if (ref && typeof ref === 'object') {
    try {
      const access = getAttachmentAccess();
      const resolved = await access.resolveAttachment({ ref });
      if (resolved.ok && resolved.target.kind === 'local') {
        resolvedPath = resolved.displayPath || resolved.displayName;
      }
    } catch {
      return { ok: false, error: 'operationFailed' };
    }
  }

  if (!resolvedPath) {
    return { ok: false, error: '缺少 filePath 参数' };
  }

  if (!handlerId || handlerId === 'default') {
    try {
      const error = await shell.openPath(resolvedPath);
      return { ok: !error, error: error || undefined };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : '打开文件失败' };
    }
  }

  try {
    await attachmentOpenWithService.open(resolvedPath, handlerId, async () => resolvedPath!);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : '打开文件失败' };
  }
}