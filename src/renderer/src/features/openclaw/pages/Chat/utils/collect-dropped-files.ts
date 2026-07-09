/**
 * Chat 拖拽文件收集工具
 * 负责区分可直接按路径暂存的文件/目录与只能按 Buffer 暂存的浏览器文件
 */

/** 目录拖拽 MIME 类型 */
export const DIRECTORY_MIME_TYPE = 'application/x-directory';

/** 带 Electron 旧版 path 字段的文件类型 */
type FileWithPath = globalThis.File & { path?: string };

/** 带 webkitRelativePath 的文件类型 */
type FileWithRelativePath = globalThis.File & { webkitRelativePath?: string };

/** 拖拽文件收集结果 */
export interface DroppedFilesCollection {
  /** 可按本地路径暂存的文件或目录 */
  pathFiles: string[];
  /** 需要按 Buffer 暂存的文件 */
  bufferFiles: globalThis.File[];
}

/** 获取 Electron 原生拖拽路径 */
export function getElectronFilePath(file: globalThis.File): string | null {
  try {
    const fromWebUtils = window.electron?.utils?.onQueryFilePath?.(file);
    if (typeof fromWebUtils === 'string' && fromWebUtils.length > 0) {
      return fromWebUtils;
    }
  } catch {
    // Electron webUtils 不可用时回退到旧版 File.path。
  }

  const filePath = (file as FileWithPath).path;
  return typeof filePath === 'string' && filePath.length > 0 ? filePath : null;
}

/** 规范化路径去重键 */
export function normalizePathKey(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  return window.electron?.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

/** 获取浏览器目录拖拽相对路径 */
function getWebkitRelativePath(file: globalThis.File): string | null {
  const relativePath = (file as FileWithRelativePath).webkitRelativePath?.trim();
  return relativePath ? relativePath : null;
}

/** 从 Windows Explorer 展开目录拖拽中推断原始目录根路径 */
export function inferExpandedFolderDropRoot(files: globalThis.File[]): string | null {
  if (files.length === 0) return null;

  const roots = files
    .map((file) => {
      const filePath = getElectronFilePath(file);
      const relativePath = getWebkitRelativePath(file);
      if (!filePath || !relativePath) return null;

      const parts = relativePath.split(/[\\/]/).filter(Boolean);
      if (parts.length < 2) return null;

      const folderName = parts[0];
      const normalizedPath = filePath.replace(/\\/g, '/');
      const normalizedRelativePath = relativePath.replace(/\\/g, '/');
      if (!folderName || !normalizedPath.endsWith(normalizedRelativePath)) {
        return null;
      }

      return filePath.slice(0, filePath.length - relativePath.length) + folderName;
    })
    .filter((value): value is string => Boolean(value));

  if (roots.length !== files.length) return null;

  const rootKey = normalizePathKey(roots[0]);
  return roots.every((root) => normalizePathKey(root) === rootKey) ? roots[0] : null;
}

/** 判断拖拽项是否为目录 */
function isDirectoryDragItem(item: DataTransferItem): boolean {
  const entry = item.webkitGetAsEntry?.();
  return entry?.isDirectory === true;
}

/** 解析目录拖拽项的本地路径 */
function resolveDirectoryDropPath(
  item: DataTransferItem,
  allFiles: globalThis.File[],
): string | null {
  const entry = item.webkitGetAsEntry?.();
  const file = item.getAsFile();
  const candidates = file
    ? [file]
    : entry?.name
      ? allFiles.filter((candidate) => candidate.name === entry.name)
      : [];

  for (const candidate of candidates) {
    const filePath = getElectronFilePath(candidate);
    if (filePath) return filePath;
  }

  return null;
}

/** 收集拖拽中的路径文件和 Buffer 文件 */
export function collectDroppedFiles(dataTransfer: DataTransfer): DroppedFilesCollection {
  const pathFiles: string[] = [];
  const bufferFiles: globalThis.File[] = [];
  const seenPaths = new Set<string>();
  const allFiles = Array.from(dataTransfer.files ?? []);

  const addPath = (filePath: string) => {
    const key = normalizePathKey(filePath);
    if (seenPaths.has(key)) return;
    seenPaths.add(key);
    pathFiles.push(filePath);
  };

  const expandedFolderRoot = inferExpandedFolderDropRoot(allFiles);
  if (expandedFolderRoot) {
    addPath(expandedFolderRoot);
    return { pathFiles, bufferFiles };
  }

  const items = dataTransfer.items ? Array.from(dataTransfer.items) : [];
  if (items.length > 0) {
    for (const item of items) {
      if (item.kind !== 'file') continue;

      if (isDirectoryDragItem(item)) {
        const directoryPath = resolveDirectoryDropPath(item, allFiles);
        if (directoryPath) addPath(directoryPath);
        continue;
      }

      const file = item.getAsFile();
      if (!file) continue;

      const filePath = getElectronFilePath(file);
      if (filePath) {
        addPath(filePath);
      } else {
        bufferFiles.push(file);
      }
    }

    return { pathFiles, bufferFiles };
  }

  for (const file of allFiles) {
    const filePath = getElectronFilePath(file);
    if (filePath) {
      addPath(filePath);
    } else {
      bufferFiles.push(file);
    }
  }

  return { pathFiles, bufferFiles };
}
