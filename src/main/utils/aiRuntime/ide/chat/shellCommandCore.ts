/**
 * shellCommandCore — agent 命令执行纯核心（洋葱圈 Core 层）
 * Bash 等价工具规格：超时钳制（默认 120s / 上限 600s）、
 * 文件副作用命令阻断（重定向/tee/sed -i，强制走 write_file/edit_file 审阅路径）、
 * 输出封顶。纯函数无 IO。
 */

/** 默认超时（毫秒） */
export const COMMAND_DEFAULT_TIMEOUT_MS = 120_000;

/** 超时上限（毫秒） */
export const COMMAND_MAX_TIMEOUT_MS = 600_000;

/** 输出封顶（字节；stdout/stderr 合计） */
export const COMMAND_MAX_OUTPUT_CHARS = 100_000;

/**
 * 命令副作用守卫（禁文件重定向/tee/sed -i，写入必须走 write_file/edit_file 审阅路径）
 * @returns 通过返回 null；违规返回原因
 */
export function checkCommandSideEffects(command: string): string | null {
  const trimmed = command.trim();
  if (!trimmed) {
    return '命令为空';
  }
  // info 剥离引号段（单/双引号内的 > 不算重定向），剩余部分做副作用检测
  const outsideQuotes = command.replace(/"[^"]*"|'[^']*'/g, '""');
  // info 重定向（> >> 2> &>）与 tee 写文件
  if (/(^|[\s;|&])>{1,2}\s*\S/.test(outsideQuotes) || /\btee\b/.test(outsideQuotes)) {
    return '命令包含文件重定向/tee；文件写入请改用 write_file 或 edit_file（支持审阅与回滚）';
  }
  // info sed -i 就地改写
  if (/\bsed\b[^\n|;]*\s-i\b/.test(outsideQuotes)) {
    return '禁止 sed -i 就地改写文件；请改用 edit_file（支持审阅与回滚）';
  }
  return null;
}

/** 钳制超时到合法区间 */
export function clampCommandTimeout(timeoutMs?: number): number {
  if (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return COMMAND_DEFAULT_TIMEOUT_MS;
  }
  return Math.min(Math.floor(timeoutMs), COMMAND_MAX_TIMEOUT_MS);
}

/** 截断命令输出（保留头部 + 截断提示） */
export function truncateCommandOutput(output: string): string {
  if (output.length <= COMMAND_MAX_OUTPUT_CHARS) {
    return output;
  }
  return `${output.slice(0, COMMAND_MAX_OUTPUT_CHARS)}\n…（输出超限，已截断至 ${COMMAND_MAX_OUTPUT_CHARS} 字符）`;
}
