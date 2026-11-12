/**
 * gitIgnoreCore — `git check-ignore -z` 输出解析与路径分批纯函数（无 IO 依赖，便于单测）。
 */

/** 单次 check-ignore 传入路径数上限（Windows 命令行长度保护） */
export const CHECK_IGNORE_BATCH_SIZE = 100;

/**
 * 解析 `git check-ignore -z`（--stdin 模式）的 NUL 分隔输出。
 * @param stdout 原始输出（每条为命中忽略规则的路径，与传入路径同形）
 * @returns 命中忽略规则的路径数组（保持输出顺序，去空段）
 */
export function parseCheckIgnoreZ(stdout: string): string[] {
  return stdout
    .split('\0')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

/**
 * 解析 `git check-ignore`（命令行传参模式）的换行分隔输出。
 * @param stdout 原始输出（每行一条命中忽略规则的路径）
 * @returns 命中忽略规则的路径数组（保持输出顺序，去空行）
 */
export function parseCheckIgnoreLines(stdout: string): string[] {
  return stdout
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

/**
 * 将路径数组切分为固定大小的批次。
 * @param items 待分批路径
 * @param size 每批上限（<=0 时按 1 处理）
 */
export function chunkPaths(items: readonly string[], size: number): string[][] {
  const step = size > 0 ? size : 1;
  const chunks: string[][] = [];
  for (let i = 0; i < items.length; i += step) {
    chunks.push(items.slice(i, i + step));
  }
  return chunks;
}

/**
 * 判断一个目录条目名是否属于资源管理器默认隐藏集合。
 * @param name 条目名
 * @param excluded 默认隐藏集合
 */
export function isExplorerEntryExcluded(name: string, excluded: ReadonlySet<string>): boolean {
  return excluded.has(name);
}
