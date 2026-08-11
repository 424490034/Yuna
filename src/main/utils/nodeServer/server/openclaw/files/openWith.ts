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

  // ref 版本：走 attachment-access（canonicalPath + session 校验）
  if (ref && typeof ref === 'object') {
    const access = getAttachmentAccess();
    const result = await access.openAttachmentWith({ ref, handlerId: String(handlerId ?? '') });
    return result.ok ? { ok: true } : { ok: false, error: result.error };
  }

  if (!filePath || typeof filePath !== 'string') {
    return { ok: false, error: '缺少 filePath 参数' };
  }

  if (!handlerId || handlerId === 'default') {
    try {
      const error = await shell.openPath(filePath);
      return { ok: !error, error: error || undefined };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : '打开文件失败' };
    }
  }

  try {
    await attachmentOpenWithService.open(filePath, handlerId, async () => filePath);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : '打开文件失败' };
  }
}
