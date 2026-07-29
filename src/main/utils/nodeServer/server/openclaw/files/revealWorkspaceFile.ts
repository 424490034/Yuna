/**
 * 在文件管理器中显示工作区文件
 * 解析工作区文件引用后，使用 shell.showItemInFolder 打开所在文件夹
 */
import type { LogicFuncProps } from '../../../router';
import { resolveWorkspaceRegularFile } from './workspace-utils';
import { shell } from 'electron';
import type { WorkspaceFileRef } from '../../../../openclaw/shared/host-api/contract';

/** 在文件管理器中显示工作区文件 */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const { ref, workspaceRoot, relativePath } = (requestBody.body || requestBody) as {
    ref?: { workspaceRoot: string; relativePath: string };
    workspaceRoot?: string;
    relativePath?: string;
  };

  // 支持两种格式：{ ref: { workspaceRoot, relativePath } } 或 { workspaceRoot, relativePath }
  const root = ref?.workspaceRoot || workspaceRoot;
  const relPath = ref?.relativePath || relativePath;

  if (!root || !relPath) {
    return { ok: false, error: 'outsideSandbox' };
  }

  const fileRef: WorkspaceFileRef = {
    workspaceRoot: String(root),
    relativePath: String(relPath),
  };

  try {
    const target = await resolveWorkspaceRegularFile(fileRef);
    shell.showItemInFolder(target);
    return { ok: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'operationFailed';
    if (message === 'outsideSandbox' || message === 'notFound' || message === 'notFile') {
      return { ok: false, error: message };
    }
    return { ok: false, error: 'operationFailed' };
  }
}