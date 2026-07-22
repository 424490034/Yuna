import * as path from 'path';
import * as fs from 'fs/promises';
import { aiLogger } from '../../../../logger';

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10MB

export interface FileAttachment {
  filename: string;
  data: string; // base64
  media_type: string;
  size: number;
}

// 简单的 MIME 类型推断
function inferMimeType(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  const mimeMap: Record<string, string> = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.pdf': 'application/pdf',
    '.txt': 'text/plain',
    '.md': 'text/markdown',
    '.json': 'application/json',
    '.csv': 'text/csv',
    '.py': 'text/x-python',
    '.ts': 'text/typescript',
    '.js': 'text/javascript',
    '.html': 'text/html',
    '.css': 'text/css',
  };
  return mimeMap[ext] || 'application/octet-stream';
}

export async function resolveWorkspaceFile(
  workspaceRoot: string,
  userPath: string,
): Promise<FileAttachment> {
  const resolved = path.resolve(workspaceRoot, userPath);

  // 解引用工作区根目录，确保一致性
  let realRoot: string;
  try {
    realRoot = await fs.realpath(workspaceRoot);
  } catch {
    throw new Error(`工作区根目录不存在: ${workspaceRoot}`);
  }

  // 第一层路径越界检查：基于 resolved 路径（不要求文件存在）
  const relative = path.relative(realRoot, resolved);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    aiLogger.warn(
      `[WorkspaceFileGuard] 路径越界拦截: ${resolved} 不在 ${realRoot} 内`,
    );
    throw new Error('文件访问被拒绝：路径越界');
  }

  // 解引用目标路径，防止符号链接逃逸
  let realTarget: string;
  try {
    realTarget = await fs.realpath(resolved);
  } catch {
    throw new Error(`文件不存在或无法访问: ${userPath}`);
  }

  // 第二层路径越界检查：基于真实路径
  const separator = path.sep;
  if (!realTarget.startsWith(realRoot + separator) && realTarget !== realRoot) {
    aiLogger.warn(
      `[WorkspaceFileGuard] 路径越界拦截: ${realTarget} 不在 ${realRoot} 内`,
    );
    throw new Error('文件访问被拒绝：路径越界');
  }

  // 检查文件类型和大小
  let fd: fs.FileHandle | undefined;
  try {
    fd = await fs.open(realTarget, 'r');
    const stat = await fd.stat();
    if (!stat.isFile()) {
      throw new Error('不是常规文件');
    }
    if (stat.size > MAX_FILE_SIZE_BYTES) {
      throw new Error(`文件过大（最大 ${MAX_FILE_SIZE_BYTES / 1024 / 1024}MB）`);
    }

    const buffer = Buffer.alloc(stat.size);
    await fd.read(buffer, 0, stat.size, 0);

    const filename = path.basename(realTarget);
    return {
      filename,
      data: buffer.toString('base64'),
      media_type: inferMimeType(filename),
      size: stat.size,
    };
  } finally {
    if (fd !== undefined) {
      await fd.close().catch(() => {});
    }
  }
}