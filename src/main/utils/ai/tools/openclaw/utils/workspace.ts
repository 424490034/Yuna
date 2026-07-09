import path from 'node:path';

// info 解析路径，处理相对路径和绝对路径
export function resolvePath(filePath: string, cwd?: string): string {
  if (path.isAbsolute(filePath)) {
    return path.normalize(filePath);
  }
  return path.resolve(cwd ?? process.cwd(), filePath);
}

// info 检查路径是否在工作区内
export function isWithinWorkspace(filePath: string, workspaceRoot: string): boolean {
  const resolved = resolvePath(filePath, workspaceRoot);
  const relative = path.relative(workspaceRoot, resolved);
  return !relative.startsWith('..') && !path.isAbsolute(relative);
}
