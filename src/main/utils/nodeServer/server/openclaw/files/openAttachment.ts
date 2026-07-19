/**
 * 打开 ACP 附件（系统默认程序）
 * 对应 hostApi.files.openAttachment
 */
import type { LogicFuncProps } from '../../../router';
import { getAttachmentAccess } from '../instance';
import type { AttachmentSourceRef } from '../../../../openclaw/shared/host-api/contract';

/** 打开附件并返回结果 */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const ref = (requestBody.body || requestBody) as unknown as AttachmentSourceRef;
  if (!ref?.sessionKey || !ref?.uri) {
    return { ok: false, error: '缺少 sessionKey 或 uri 参数' };
  }
  try {
    const access = getAttachmentAccess();
    return await access.openAttachment(ref);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : '打开附件失败' };
  }
}