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

  // ref 版本：走 attachment-access（canonicalPath + session 校验）
  if (ref && typeof ref === 'object') {
    const access = getAttachmentAccess();
    const result = await access.revealAttachment(ref);
    return result.ok ? { ok: true } : { ok: false, error: result.error };
  }

  if (!filePath || typeof filePath !== 'string') {
    return { ok: false, error: '缺少 filePath 参数' };
  }

  shell.showItemInFolder(filePath);
  return { ok: true };
}
