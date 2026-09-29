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
 * （leading `../` 不做剥离重映射——明确拒绝语义，防止写错位置无感知）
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

/**
 * 外部文件（工作区外拖入编辑器）虚拟根键。
 * 不落任何 folder 记忆，仅作为「该路径不走工作区沙箱」的通道标记；
 * 取值与 folder 键（'main' / 规范化绝对路径）不冲突。
 */
export const EXTERNAL_ROOT_KEY = 'ext';

/**
 * 解析外部文件绝对路径（仅 rootKey 为 EXTERNAL_ROOT_KEY 时生效）。
 * 相对路径/空串一律返回 null：外部编辑必须由渲染层给出绝对路径，
 * 否则会按工作区相对路径解析，误读误写工作区内的同名文件。
 */
export function resolveExternalAbsPath(rootKey: string, rel: string): string | null {
  if (rootKey !== EXTERNAL_ROOT_KEY) {
    return null;
  }
  if (!rel || !path.isAbsolute(rel)) {
    return null;
  }
  return path.normalize(rel);
}
