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
 * （leading `../` 不做剥离重映射——对齐 Async 明确拒绝语义，防止写错位置无感知）
 */
export function resolveInRoot(root: string, rel: string): string | null {
  if (path.isAbsolute(rel)) {
    return null;
  }
  // info 统一根路径分隔符（openPath 可存正斜杠形式，Windows 下与 target 反斜杠不一致会误判越界）
  const normalizedRoot = path.normalize(root);
  const normalized = path.normalize(rel);
  if (normalized === '' || normalized === '.') {
    return normalizedRoot;
  }
  const target = path.resolve(normalizedRoot, normalized);
  const rootWithSep = normalizedRoot.endsWith(path.sep)
    ? normalizedRoot
    : normalizedRoot + path.sep;
  return target === normalizedRoot || target.startsWith(rootWithSep)
    ? target
    : null;
}
