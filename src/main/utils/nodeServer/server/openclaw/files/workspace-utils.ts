/**
 * 工作区沙箱路径解析工具集
 * 提供安全的沙箱路径验证、文件打开、MIME 类型映射等核心功能
 */
import { open } from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import type { FilePreviewError } from '../../../../openclaw/shared/host-api/contract';
import type { WorkspaceFileRef } from '../../../../openclaw/shared/host-api/contract';

/** 最大可读文件大小（50MB） */
export const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024;

/** MIME 类型映射表 */
export const EXT_MIME_MAP: Record<string, string> = {
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.json': 'application/json',
  '.xml': 'application/xml',
  '.yaml': 'application/x-yaml',
  '.yml': 'application/x-yaml',
  '.toml': 'application/toml',
  '.csv': 'text/csv',
  '.html': 'text/html',
  '.htm': 'text/html',
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.jsx': 'application/javascript',
  '.ts': 'application/typescript',
  '.tsx': 'application/typescript',
  '.py': 'text/x-python',
  '.rb': 'text/x-ruby',
  '.java': 'text/x-java',
  '.go': 'text/x-go',
  '.rs': 'text/x-rust',
  '.sh': 'application/x-sh',
  '.bat': 'application/x-bat',
  '.ps1': 'application/x-powershell',
  '.env': 'application/x-env',
  '.gitignore': 'application/x-gitignore',
  '.dockerfile': 'application/x-dockerfile',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.bmp': 'image/bmp',
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.zip': 'application/zip',
  '.tar': 'application/x-tar',
  '.gz': 'application/gzip',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.log': 'text/plain',
  '.lock': 'application/json',
  '.jsonc': 'application/json',
  '.editorconfig': 'application/x-editorconfig',
  '.prettierrc': 'application/json',
  '.eslintrc': 'application/json',
};

/** 获取文件扩展名对应的 MIME 类型 */
export function getMimeType(ext: string): string {
  return EXT_MIME_MAP[ext.toLowerCase()] || 'application/octet-stream';
}

/** 判断 child 路径是否在 parent 目录内部（安全沙箱校验） */
export function isPathInside(child: string, parent: string): boolean {
  const relative = path.relative(parent, child);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/** 将工作区文件引用解析为绝对路径，并进行沙箱验证 */
export async function resolveWorkspaceTarget(ref: WorkspaceFileRef): Promise<string> {
  const { workspaceRoot, relativePath } = ref;
  if (!workspaceRoot || !relativePath) {
    throw workspaceError('outsideSandbox');
  }

  // 将 relativePath 相对于 workspaceRoot 解析为绝对路径
  const resolved = path.resolve(workspaceRoot, relativePath);

  // 使用 realpath 获取真实路径（防范符号链接逃逸）
  let realWorkspaceRoot: string;
  try {
    realWorkspaceRoot = await path.resolve(workspaceRoot);
  } catch {
    throw workspaceError('notFound');
  }

  let realTarget: string;
  try {
    realTarget = await path.resolve(resolved);
  } catch {
    throw workspaceError('notFound');
  }

  // 验证目标路径是否在沙箱内
  if (!isPathInside(realTarget, realWorkspaceRoot) && realTarget !== realWorkspaceRoot) {
    throw workspaceError('outsideSandbox');
  }

  return realTarget;
}

/** 解析工作区文件引用并确保目标为常规文件 */
export async function resolveWorkspaceRegularFile(ref: WorkspaceFileRef): Promise<string> {
  const target = await resolveWorkspaceTarget(ref);
  const { stat } = await import('node:fs/promises');
  try {
    const stats = await stat(target);
    if (!stats.isFile()) {
      throw workspaceError('notFile');
    }
    return target;
  } catch (error) {
    if (error instanceof Error && (error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw workspaceError('notFound');
    }
    throw workspaceError('operationFailed');
  }
}

/** 以 O_NOFOLLOW 安全模式打开文件，防止符号链接攻击 */
export async function openWorkspaceTarget(ref: WorkspaceFileRef): Promise<import('node:fs/promises').FileHandle> {
  const target = await resolveWorkspaceRegularFile(ref);
  try {
    const fd = await open(target, constants.O_RDONLY | constants.O_NOFOLLOW);
    return fd;
  } catch {
    throw workspaceError('operationFailed');
  }
}

/** 读取已打开的文件句柄，带大小限制 */
export async function readOpenedFile(
  handle: import('node:fs/promises').FileHandle,
  maxBytes: number = MAX_FILE_SIZE_BYTES,
): Promise<Buffer> {
  const stats = await handle.stat();
  if (stats.size > maxBytes) {
    throw workspaceError('tooLarge');
  }
  const buffer = await handle.readFile();
  if (buffer.length > maxBytes) {
    throw workspaceError('tooLarge');
  }
  return buffer;
}

/** 将错误标准化为 FilePreviewError 字符串 */
export function workspaceError(error: FilePreviewError): Error {
  switch (error) {
    case 'outsideSandbox':
      return new Error('outsideSandbox');
    case 'notFound':
      return new Error('notFound');
    case 'notFile':
      return new Error('notFile');
    case 'tooLarge':
      return new Error('tooLarge');
    case 'binary':
      return new Error('binary');
    case 'operationFailed':
      return new Error('operationFailed');
    default:
      return new Error('operationFailed');
  }
}