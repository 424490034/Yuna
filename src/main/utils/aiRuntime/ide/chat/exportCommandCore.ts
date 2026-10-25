/**
 * 会话导出命令解析与消息装配
 *
 * 口径：
 * - `/export` 缺省导出 Markdown，`/export json` 导出 JSON；
 * - 只导出用户与助手正文，命令原文本身不进入导出内容；
 * - 文件名使用线程 id 与时间戳，避免覆盖历史导出。
 */

/** 导出格式 */
export type ExportFormat = 'markdown' | 'json' | 'docx' | 'xlsx' | 'pptx' | 'html' | 'epub';

/** 命令解析结论 */
export interface ParsedExportCommand {
  /** 导出格式（解析失败时为缺省 markdown） */
  format: ExportFormat;
  /** 参数错误说明（有值表示只回显用法，不执行导出） */
  error?: string;
}

/** 命令匹配（支持中英文命令名，可选格式参数） */
const EXPORT_COMMAND_PATTERN = /^\/(?:export|导出)(?:\s+(.*))?$/i;

/**
 * 解析导出命令
 *
 * @param text 用户输入
 * @returns 解析结论；非导出命令返回 null
 */
export function parseExportCommand(text: string): ParsedExportCommand | null {
  const match = EXPORT_COMMAND_PATTERN.exec(text.trim());
  if (!match) {
    return null;
  }
  const arg = (match[1] ?? '').trim().toLowerCase();
  if (!arg || arg === 'md' || arg === 'markdown') {
    return { format: 'markdown' };
  }
  if (arg === 'json') {
    return { format: 'json' };
  }
  if (arg === 'docx' || arg === 'word') {
    return { format: 'docx' };
  }
  if (arg === 'xlsx' || arg === 'excel') {
    return { format: 'xlsx' };
  }
  if (arg === 'pptx' || arg === 'ppt') {
    return { format: 'pptx' };
  }
  if (arg === 'html' || arg === 'htm') {
    return { format: 'html' };
  }
  if (arg === 'epub') {
    return { format: 'epub' };
  }
  return {
    format: 'markdown',
    error: `未知导出格式：${arg}（支持 md / json / docx / xlsx / pptx / html / epub）`,
  };
}

/** 是否为导出命令 */
export function isExportCommandText(text: string): boolean {
  return parseExportCommand(text) !== null;
}

/** 导出文件扩展名 */
export function exportFileExtension(
  format: ExportFormat,
): 'md' | 'json' | 'docx' | 'xlsx' | 'pptx' | 'html' | 'epub' {
  if (format === 'markdown') {
    return 'md';
  }
  return format;
}

/**
 * 生成导出文件名
 *
 * @param threadId 线程 id
 * @param format 导出格式
 * @param now 时间戳（可注入）
 * @returns 文件名
 */
export function buildExportFileName(
  threadId: string,
  format: ExportFormat,
  now = Date.now(),
): string {
  const safeThread = threadId.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 40) || 'session';
  const stamp = new Date(now).toISOString().replace(/[:.]/g, '-');
  return `yuna-session-${safeThread}-${stamp}.${exportFileExtension(format)}`;
}

/** 导出源消息最小形态 */
export interface ExportSourceMessage {
  /** 角色 */
  role: string;
  /** 正文 */
  content: string;
  /** 时间戳（可选） */
  at?: number;
}

/**
 * 装配导出消息（过滤系统/工具消息）
 *
 * @param messages 会话历史
 * @returns 导出消息
 */
export function toExportMessages(
  messages: readonly ExportSourceMessage[],
): Array<{ role: string; content: string; at?: number }> {
  return messages
    .filter((message) => message.role === 'user' || message.role === 'assistant')
    .map((message) => ({
      role: message.role,
      content: message.content,
      ...(message.at ? { at: message.at } : {}),
    }));
}
