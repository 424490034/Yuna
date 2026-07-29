/**
 * 获取工作区文件状态信息
 * 通过沙箱安全路径解析后返回文件大小、修改时间、类型等信息
 */
import type { LogicFuncProps } from '../../../router';
import { resolveWorkspaceTarget } from './workspace-utils';
import { stat } from 'node:fs/promises';
import type { WorkspaceFileRef } from '../../../../openclaw/shared/host-api/contract';

/** 获取工作区文件状态信息 */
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
    const target = await resolveWorkspaceTarget(ref);
    const stats = await stat(target);
    return {
      ok: true,
      size: stats.size,
      mtime: stats.mtimeMs,
      isFile: stats.isFile(),
      isDir: stats.isDirectory(),
      readOnly: true,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'operationFailed';
    return { ok: false, error: message };
  }
}