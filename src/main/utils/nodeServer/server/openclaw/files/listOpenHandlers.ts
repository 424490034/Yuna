/**
 * 列出指定文件的可用打开方式
 * 支持两种格式：{ filePath: string }（旧版）和 { ref: AttachmentFileRef }（新版）
 */
import type { LogicFuncProps } from '../../../router';
import { attachmentOpenWithService } from '../../../../openclaw/services/attachment-open-with';
import { getAttachmentAccess } from '../instance';
import type { AttachmentFileRef } from '../../../../openclaw/shared/host-api/contract';

/** 列出指定文件的可用打开方式 */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const body = requestBody.body || requestBody;
  const { filePath, ref } = body as { filePath?: string; ref?: AttachmentFileRef };

  // ref 版本：走 attachment-access（拿 canonicalPath + session 校验），
  // 避免 resolveAttachment 只返回 basename 导致路径失效
  if (ref && typeof ref === 'object') {
    const access = getAttachmentAccess();
    const result = await access.listAttachmentOpenHandlers(ref);
    return result.ok
      ? { ok: true, platform: result.platform, handlers: result.handlers }
      : { ok: false, error: result.error };
  }

  if (!filePath || typeof filePath !== 'string') {
    return { ok: false, error: '缺少 filePath 参数' };
  }

  try {
    const handlers = await attachmentOpenWithService.list(filePath);
    return { ok: true, handlers };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : '获取打开方式失败' };
  }
}
