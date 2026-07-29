/**
 * 从工作区读取二进制文件
 * 通过沙箱安全路径解析后读取文件内容并返回 Base64 编码的数据
 */
import type { LogicFuncProps } from '../../../router';
import { resolveWorkspaceRegularFile, getMimeType, readOpenedFile, MAX_FILE_SIZE_BYTES } from './workspace-utils';
import { open } from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import type { WorkspaceFileRef } from '../../../../openclaw/shared/host-api/contract';

/** 读取工作区二进制文件内容，返回 Base64 编码数据 */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const { workspaceRoot, relativePath, maxBytes } = (requestBody.body || requestBody) as Record<string, unknown>;
  if (!workspaceRoot || !relativePath) {
    return { ok: false, error: 'outsideSandbox' };
  }

  const ref: WorkspaceFileRef = {
    workspaceRoot: String(workspaceRoot),
    relativePath: String(relativePath),
  };
  const sizeLimit = typeof maxBytes === 'number' ? maxBytes : MAX_FILE_SIZE_BYTES;

  try {
    const target = await resolveWorkspaceRegularFile(ref);
    const ext = path.extname(target);
    const mimeType = getMimeType(ext);

    const fd = await open(target, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const buffer = await readOpenedFile(fd, sizeLimit);
      return { ok: true, data: buffer.toString('base64'), mimeType, size: buffer.length, readOnly: true };
    } finally {
      await fd.close().catch(() => {});
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'operationFailed';
    return { ok: false, error: message };
  }
}