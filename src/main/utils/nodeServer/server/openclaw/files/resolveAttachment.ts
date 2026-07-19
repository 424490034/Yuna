/**
 * 解析 ACP 附件引用
 * 对应 hostApi.files.resolveAttachment
 */
import type { LogicFuncProps } from '../../../router';
import { getAttachmentAccess } from '../instance';
import type { ResolveAttachmentPayload } from '../../../../openclaw/shared/host-api/contract';

/** 解析附件引用并返回结果 */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const payload = (requestBody.body || requestBody) as unknown as ResolveAttachmentPayload;
  if (!payload?.ref) {
    return { ok: false, error: '缺少 ref 参数' };
  }
  try {
    const access = getAttachmentAccess();
    return await access.resolveAttachment(payload);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : '解析附件失败' };
  }
}