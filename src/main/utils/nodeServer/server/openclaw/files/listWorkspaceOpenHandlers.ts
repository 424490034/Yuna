/**
 * 列出工作区文件的可用打开方式
 * 解析工作区文件引用后，委托 attachmentOpenWithService 查询可用程序
 */
import type { LogicFuncProps } from '../../../router';
import { resolveWorkspaceRegularFile } from './workspace-utils';
import { attachmentOpenWithService } from '../../../../openclaw/services/attachment-open-with';
import type { WorkspaceFileRef } from '../../../../openclaw/shared/host-api/contract';

/** 列出工作区文件的可用打开方式 */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const { workspaceRoot, relativePath } = (requestBody.body || requestBody) as Record<string, unknown>;
  if (!workspaceRoot || !relativePath) {
    return { ok: false, error: 'outsideSandbox' };
  }

  const ref: WorkspaceFileRef = {
    workspaceRoot: String(workspaceRoot),
    relativePath: String(relativePath),
  };

  try {
    const target = await resolveWorkspaceRegularFile(ref);
    const handlers = await attachmentOpenWithService.list(target);
    return {
      ok: true,
      platform: attachmentOpenWithService.platform,
      handlers,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'operationFailed';
    if (message === 'outsideSandbox' || message === 'notFound' || message === 'notFile') {
      return { ok: false, error: message };
    }
    return { ok: false, error: 'operationFailed' };
  }
}