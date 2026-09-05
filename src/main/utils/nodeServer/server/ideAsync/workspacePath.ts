/**
 * workspacePath — 工作区路径沙箱工具（纯函数，无 Electron 依赖）。
 *
 * 供 workspaceRpc 等服务将相对路径解析到工作区根内，
 * 防御路径穿越（绝对路径/上跳越界拒绝），根目录本身以空串或 `.` 表示。
 */

import path from 'node:path';

/**
 * 将相对路径解析到工作区根内。
 * @returns 根内绝对路径；空串/`.` 返回根本身；越界或非法返回 null
 */
export function resolveInRoot(root: string, rel: string): string | null {
  if (path.isAbsolute(rel)) {
    return null;
  }
  const normalized = path.normalize(rel).replace(/^(\.\.[/\\])+/, '');
  if (normalized === '' || normalized === '.') {
    return root;
  }
  const target = path.resolve(root, normalized);
  const rootWithSep = root.endsWith(path.sep) ? root : root + path.sep;
  return target === root || target.startsWith(rootWithSep) ? target : null;
}
