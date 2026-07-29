/**
 * 使用指定程序打开工作区文件
 * 解析工作区文件引用后，委托 attachmentOpenWithService 打开文件
 */
import type { LogicFuncProps } from '../../../router';
import { resolveWorkspaceRegularFile } from './workspace-utils';
import { attachmentOpenWithService } from '../../../../openclaw/services/attachment-open-with';
import { shell } from 'electron';
import type { WorkspaceFileRef } from '../../../../openclaw/shared/host-api/contract';

/** 使用指定程序打开工作区文件 */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const { ref, handlerId } = (requestBody.body || requestBody) as {
    ref?: { workspaceRoot: string; relativePath: string };
    handlerId?: string;
    workspaceRoot?: string;
    relativePath?: string;
  };

  // 支持两种格式：{ ref: { workspaceRoot, relativePath }, handlerId } 或 { workspaceRoot, relativePath, handlerId }
  const workspaceRoot = ref?.workspaceRoot || (requestBody.body || requestBody)?.workspaceRoot;
  const relativePath = ref?.relativePath || (requestBody.body || requestBody)?.relativePath;

  if (!workspaceRoot || !relativePath) {
    return { ok: false, error: 'outsideSandbox' };
  }

  const fileRef: WorkspaceFileRef = {
    workspaceRoot: String(workspaceRoot),
    relativePath: String(relativePath),
  };

  try {
    const target = await resolveWorkspaceRegularFile(fileRef);

    if (!handlerId || handlerId === 'default') {
      const error = await shell.openPath(target);
      if (error) {
        return { ok: false, error: 'operationFailed' };
      }
      return { ok: true };
    }

    await attachmentOpenWithService.open(target, handlerId, async () => target);
    return { ok: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'operationFailed';
    if (message === 'outsideSandbox' || message === 'notFound' || message === 'notFile') {
      return { ok: false, error: message };
    }
    return { ok: false, error: 'operationFailed' };
  }
}