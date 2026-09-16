/**
 * workspaceFileCore — .yuna-workspace 工作区文件序列化/解析纯函数（无 Electron 依赖）。
 *
 * 文件格式（对齐 VS Code .code-workspace 语义）：
 *   { "folders": [{ "path": "." , "name": "main" }, { "path": "../lib" }] }
 * - folders[0] 恒为主项目
 * - 相对路径基准 = 工作区文件所在目录；"." 表示文件所在目录自身
 * - untitled 临时文件写绝对路径；保存时改写为相对路径（跨盘符回退绝对）
 */

import path from 'node:path';

/** path 相对化：同盘符返回正斜杠相对路径（含 `../` 上跳）；跨盘符返回规范化绝对路径；同目录写 "." */
function relativize(fromDir: string, toPath: string): string {
  const rel = path.relative(fromDir, toPath);
  if (rel === '') {
    return '.';
  }
  // info 跨盘符（如 D:→E:）时 relative 返回绝对路径，直接保留；其余（含 ../ 上跳）均为合法相对路径
  if (path.isAbsolute(rel)) {
    return path.normalize(toPath);
  }
  // info 工作区文件跨平台交换，统一正斜杠（Windows path.relative 产生反斜杠）
  return rel.replace(/\\/g, '/');
}

/** 取目录名（basename），供保存文件时生成主项目 name 字段 */
function basenameOf(p: string): string {
  const parts = p.replace(/\\/g, '/').split('/').filter(Boolean);
  return parts[parts.length - 1] ?? p;
}

/**
 * untitled 组合工作区序列化（临时文件）：folders 全部绝对路径，主项目在前。
 */
export function serializeUntitledFolders(folderAbsPaths: string[]): string {
  return JSON.stringify(
    {
      folders: folderAbsPaths.map((abs) => ({ path: path.normalize(abs) })),
    },
    null,
    2,
  );
}

/**
 * 保存序列化：主项目与参考项目统一写相对 targetDir 的路径（跨盘符回退绝对），
 * name 取目录名；文件保存在主项目内部时主项目路径自然退化为 "."。
 */
export function serializeWorkspaceFoldersForSave(params: {
  mainRoot: string;
  refPaths: string[];
  targetDir: string;
}): string {
  const { mainRoot, refPaths, targetDir } = params;
  return JSON.stringify(
    {
      folders: [
        { path: relativize(targetDir, mainRoot), name: basenameOf(mainRoot) },
        ...refPaths.map((abs) => ({ path: relativize(targetDir, abs), name: basenameOf(abs) })),
      ],
    },
    null,
    2,
  );
}

/** 解析成功结果：主项目根 + 参考项目绝对路径列表（保持文件顺序） */
export type ParsedWorkspaceFile =
  | { ok: true; mainRoot: string; refPaths: string[] }
  | { ok: false; error: string };

/**
 * 解析 .yuna-workspace 文件内容：相对路径按文件所在目录还原为绝对路径。
 * 损坏 JSON / folders 非数组 / 空 folders / 条目缺 path 均拒绝。
 */
export function parseWorkspaceFileContent(
  content: string,
  configAbsPath: string,
): ParsedWorkspaceFile {
  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch {
    return { ok: false, error: 'invalid-workspace-file' };
  }
  const folders = (raw as { folders?: unknown })?.folders;
  if (!Array.isArray(folders) || folders.length === 0) {
    return { ok: false, error: 'invalid-workspace-file' };
  }
  const baseDir = path.dirname(configAbsPath);
  const entries: Array<{ path: string }> = [];
  for (const item of folders) {
    if (!item || typeof item !== 'object') {
      return { ok: false, error: 'invalid-workspace-file' };
    }
    const p = (item as { path?: unknown }).path;
    if (typeof p !== 'string' || !p.trim()) {
      return { ok: false, error: 'invalid-workspace-file' };
    }
    entries.push({ path: p });
  }
  const mainRoot = path.isAbsolute(entries[0].path)
    ? path.normalize(entries[0].path)
    : path.resolve(baseDir, entries[0].path);
  const refPaths = entries.slice(1).map((e) =>
    path.isAbsolute(e.path) ? path.normalize(e.path) : path.resolve(baseDir, e.path),
  );
  return { ok: true, mainRoot, refPaths };
}
