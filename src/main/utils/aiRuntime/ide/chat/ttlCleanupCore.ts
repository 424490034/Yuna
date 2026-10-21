/**
 * ttlCleanupCore — 工具产物与临时目录 TTL 清理纯核心（洋葱圈 Core 层）
 *
 * 职责：按保留期判定哪些运行期产物应被清理。记忆目录（长期记忆）显式豁免，
 * 任何清理动作都不得触碰。
 */

/** 工具产物保留天数 */
export const TOOL_RESULT_TTL_DAYS = 7;

/** 临时目录保留天数 */
export const TMP_TTL_DAYS = 3;

/** 永不清理的目录（长期记忆） */
export const EXEMPT_DIRS = ['.yuna/memory'] as const;

/** 参与判定的文件信息 */
export interface TtlFile {
  /** 相对仓库根或工作区的路径 */
  path: string;
  /** 最后修改时间（毫秒） */
  mtimeMs: number;
}

/** 归一化路径分隔符为正斜杠（Windows 反斜杠统一） */
function normalizePath(path: string): string {
  return path.replace(/\\/g, '/');
}

/** 判断路径是否落在豁免目录内 */
function isExempt(path: string): boolean {
  const normalized = normalizePath(path);
  return EXEMPT_DIRS.some((dir) => normalized.startsWith(`${dir}/`) || normalized === dir);
}

/**
 * 判定待清理文件清单：
 * 工具产物按 7 天、临时目录按 3 天；记忆目录与未知目录一律不清理。
 */
export function selectTtlVictims(
  files: readonly TtlFile[],
  nowMs: number,
  opts?: { toolResultDays?: number; tmpDays?: number },
): string[] {
  const toolResultDays = opts?.toolResultDays ?? TOOL_RESULT_TTL_DAYS;
  const tmpDays = opts?.tmpDays ?? TMP_TTL_DAYS;
  const toolResultMs = toolResultDays * 24 * 60 * 60 * 1000;
  const tmpMs = tmpDays * 24 * 60 * 60 * 1000;
  const victims: string[] = [];
  for (const file of files) {
    if (isExempt(file.path)) {
      continue;
    }
    const normalized = normalizePath(file.path);
    const isToolResult = normalized.includes('/tool-results/') || normalized.includes('.yuna/tool-results/');
    const isTmp = normalized.includes('.yuna/tmp/');
    if (!isToolResult && !isTmp) {
      continue;
    }
    const limit = isToolResult ? toolResultMs : tmpMs;
    const age = nowMs - file.mtimeMs;
    if (age >= limit) {
      victims.push(file.path);
    }
  }
  return victims;
}
