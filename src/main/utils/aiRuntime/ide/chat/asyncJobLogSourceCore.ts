/**
 * asyncJobLogSourceCore — 后台任务日志来源标注纯函数。
 * 从真实命令文本解析输出重定向目标；无重定向时按 stdout/stderr 管道描述。
 */

/** 日志来源类别：重定向文件 / 管道 */
export type IdeJobLogSourceKind = 'file' | 'pipe';

/** 后台任务日志来源（写入任务快照供面板显式展示） */
export interface IdeJobLogSource {
  /** 来源类别 */
  kind: IdeJobLogSourceKind;
  /** 重定向目标路径（kind=file 时） */
  path?: string;
  /** 管道生产者（kind=pipe 时） */
  producer?: string;
  /** 管道消费者（kind=pipe 时） */
  consumer?: string;
}

/** 空设备目标（不视为可读日志文件） */
const NULL_TARGETS = new Set(['/dev/null', 'nul', 'NUL', 'NULL']);

/** 重定向匹配：>、>>、2>、&> 等操作符后的目标；FD 复制（2>&1）由目标字符集排除 */
const REDIRECT_PATTERN = /(?:\d?>>?|&>)\s*("[^"]*"|'[^']*'|[^\s;&|<>]+)/g;

/**
 * 去掉目标两端引号。
 * @param target 原始目标
 * @returns 去引号后的目标
 */
function stripQuotes(target: string): string {
  const trimmed = target.trim();
  const quoted =
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"));
  return quoted ? trimmed.slice(1, -1) : trimmed;
}

/**
 * 从命令文本解析最后一个文件重定向目标。
 * @param command 命令文本
 * @returns 目标路径；无有效文件重定向时返回 undefined
 */
export function parseRedirectTarget(command: string): string | undefined {
  let found: string | undefined;
  REDIRECT_PATTERN.lastIndex = 0;
  let match = REDIRECT_PATTERN.exec(command);
  while (match !== null) {
    const target = stripQuotes(match[1] ?? '');
    // info 跳过 FD 复制、空设备与直接回复通道；其余视为真实文件目标
    const skip =
      !target ||
      target.startsWith('&') ||
      target.startsWith('out://') ||
      NULL_TARGETS.has(target);
    if (!skip) {
      found = target;
    }
    match = REDIRECT_PATTERN.exec(command);
  }
  return found;
}

/**
 * 解析任务日志来源：有文件重定向时标注目标路径，否则标注 stdout/stderr 管道。
 * @param commandText 任务完整命令文本
 * @returns 日志来源
 */
export function resolveJobLogSource(commandText: string | undefined): IdeJobLogSource {
  const target = commandText ? parseRedirectTarget(commandText) : undefined;
  if (target) {
    return { kind: 'file', path: target };
  }
  return { kind: 'pipe', producer: 'command stdout/stderr', consumer: 'job output buffer' };
}
