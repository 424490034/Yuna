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

  try {
    const handlers = await attachmentOpenWithService.list(resolvedPath);
    return { ok: true, handlers };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : '获取打开方式失败' };
  }
}