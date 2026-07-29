/**
 * 从工作区读取文本文件
 * 通过沙箱安全路径解析后读取文件内容并返回
 */
import type { LogicFuncProps } from '../../../router';
import { resolveWorkspaceRegularFile, getMimeType, readOpenedFile } from './workspace-utils';
import { open } from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import type { WorkspaceFileRef } from '../../../../openclaw/shared/host-api/contract';

/** 读取工作区文本文件内容 */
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
    const ext = path.extname(target);
    const mimeType = getMimeType(ext);

    const fd = await open(target, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const buffer = await readOpenedFile(fd);
      // 检测是否为二进制文件（包含空字节）
      const isBinary = buffer.includes(0);
      if (isBinary) {
        return { ok: false, error: 'binary' };
      }
      const content = buffer.toString('utf-8');
      return { ok: true, content, mimeType, size: buffer.length, readOnly: true };
    } finally {
      await fd.close().catch(() => {});
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'operationFailed';
    return { ok: false, error: message };
  }
}