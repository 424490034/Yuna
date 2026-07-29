/**
 * 在文件管理器中显示指定文件
 * 支持两种格式：{ filePath: string }（旧版）和 { ref: AttachmentFileRef }（新版）
 */
import type { LogicFuncProps } from '../../../router';
import { shell } from 'electron';
import { getAttachmentAccess } from '../instance';
import type { AttachmentFileRef } from '../../../../openclaw/shared/host-api/contract';

/** 在文件管理器中显示指定文件 */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const body = requestBody.body || requestBody;
  const { filePath, ref } = body as { filePath?: string; ref?: AttachmentFileRef };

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

  shell.showItemInFolder(resolvedPath);
  return { ok: true };
}