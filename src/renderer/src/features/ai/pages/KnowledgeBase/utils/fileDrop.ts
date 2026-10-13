// info 获取拖拽文件在文件系统中的绝对路径
// info 优先使用 preload 暴露的 webUtils.getPathForFile，回退到 Electron 旧版 File.path
export function getDroppedFilePath(file: globalThis.File): string | null {
  try {
    const electron = window.electron as
      | { getPathForFile?: (file: globalThis.File) => string }
      | undefined;
    const fromWebUtils = electron?.getPathForFile?.(file);
    if (typeof fromWebUtils === 'string' && fromWebUtils.length > 0) {
      return fromWebUtils;
    }
  } catch {
    // info webUtils 不可用时回退到 File.path
  }

  const legacyPath = (file as globalThis.File & { path?: string }).path;
  return typeof legacyPath === 'string' && legacyPath.length > 0
    ? legacyPath
    : null;
}
