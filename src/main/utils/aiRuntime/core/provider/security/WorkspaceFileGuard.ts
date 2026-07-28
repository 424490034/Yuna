// info 工作区文件守卫
// info 防止路径遍历攻击和提示注入导致的越权文件访问
// info 设计原则：纵深防御（defense-in-depth）

import * as fs from 'fs';
import * as path from 'path';
import type { FileAttachment } from './types';

// info 最大文件大小（10MB）
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;

// info 文件扩展名到 MIME 类型的映射
const FILE_EXTENSION_MIME_MAP: Record<string, string> = {
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.json': 'application/json',
  '.yaml': 'text/yaml',
  '.yml': 'text/yaml',
  '.xml': 'text/xml',
  '.csv': 'text/csv',
  '.html': 'text/html',
  '.htm': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.ts': 'text/typescript',
  '.tsx': 'text/typescript',
  '.jsx': 'text/javascript',
  '.py': 'text/x-python',
  '.java': 'text/x-java',
  '.go': 'text/x-go',
  '.rs': 'text/x-rust',
  '.sh': 'text/x-shellscript',
  '.bash': 'text/x-shellscript',
  '.sql': 'text/x-sql',
  '.toml': 'text/toml',
  '.env': 'text/plain',
  '.gitignore': 'text/plain',
  '.dockerfile': 'text/plain',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.pdf': 'application/pdf',
};

// info 推断文件的 MIME 类型
function inferMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return FILE_EXTENSION_MIME_MAP[ext] || 'application/octet-stream';
}

// info 安全地解析工作区文件
// info 返回 FileAttachment 或在失败时抛出错误
export function resolveWorkspaceFile(
  workspaceRoot: string,
  userPath: string,
): FileAttachment {
  // info 步骤 1：路径解析
  const resolvedPath = path.resolve(workspaceRoot, userPath);

  // info 步骤 2：获取真实路径（消除 ../ 和符号链接）
  let realTarget: string;
  try {
    realTarget = fs.realpathSync(resolvedPath);
  } catch {
    throw new Error(`File not found or inaccessible: ${userPath}`);
  }

  // info 步骤 3：边界检查
  let realRoot: string;
  try {
    realRoot = fs.realpathSync(workspaceRoot);
  } catch {
    throw new Error(`Workspace root not accessible: ${workspaceRoot}`);
  }

  // info 使用 path.sep 防止同级目录前缀匹配攻击
  const expectedPrefix = realRoot.endsWith(path.sep) ? realRoot : realRoot + path.sep;
  if (!realTarget.startsWith(expectedPrefix)) {
    throw new Error(`Path traversal detected: ${userPath} is outside workspace`);
  }

  // info 步骤 4：文件存在性检查
  if (!fs.existsSync(realTarget)) {
    throw new Error(`File not found: ${userPath}`);
  }

  // info 步骤 5：文件类型检查（必须是普通文件）
  const stat = fs.statSync(realTarget);
  if (!stat.isFile()) {
    throw new Error(`Not a regular file: ${userPath}`);
  }

  // info 步骤 6：预读大小检查
  if (stat.size > MAX_FILE_SIZE_BYTES) {
    throw new Error(
      `File too large: ${userPath} (${stat.size} bytes, max ${MAX_FILE_SIZE_BYTES} bytes)`,
    );
  }

  // info 步骤 7：读取文件内容
  const content = fs.readFileSync(realTarget);

  // info 后读大小检查（防止 TOCTOU 竞态）
  if (content.length > MAX_FILE_SIZE_BYTES) {
    throw new Error(
      `File size exceeded after read: ${userPath} (${content.length} bytes)`,
    );
  }

  // info 步骤 8：推断 MIME 类型
  const mediaType = inferMimeType(realTarget);

  // info 步骤 9：返回文件附件
  return {
    filename: path.basename(realTarget),
    data: content.toString('base64'),
    mediaType,
    size: content.length,
  };
}

// info 检查文件是否在工作区内（不读取文件，仅检查路径）
export function isPathWithinWorkspace(workspaceRoot: string, userPath: string): boolean {
  try {
    const resolvedPath = path.resolve(workspaceRoot, userPath);
    const realTarget = fs.realpathSync(resolvedPath);
    const realRoot = fs.realpathSync(workspaceRoot);
    const expectedPrefix = realRoot.endsWith(path.sep) ? realRoot : realRoot + path.sep;
    return realTarget.startsWith(expectedPrefix);
  } catch {
    return false;
  }
}