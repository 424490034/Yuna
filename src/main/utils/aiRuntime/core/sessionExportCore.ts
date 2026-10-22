/**
 * 会话导出
 *
 * 口径：
 * - 支持 Markdown 与 JSON 两种导出格式（零依赖，不引入文档库）；
 * - 导出前可注入脱敏函数（默认原样输出，由调用方接入脱敏实现）；
 * - 工具消息默认折叠为摘要行，避免导出文件过大；可显式保留全文。
 */

/** 导出的消息 */
export interface ExportMessage {
  /** 角色 */
  role: string;
  /** 正文 */
  content: string;
  /** 时间戳（毫秒，可选） */
  at?: number;
}

/** 导出选项 */
export interface SessionExportOptions {
  /** 会话标题 */
  title?: string;
  /** 格式 */
  format?: 'markdown' | 'json';
  /** 是否保留工具消息全文（缺省折叠） */
  includeToolContent?: boolean;
  /** 脱敏函数（缺省不脱敏） */
  anonymize?: (text: string) => string;
}

/** 导出结论 */
export interface SessionExportResult {
  /** 导出文本 */
  text: string;
  /** 格式 */
  format: 'markdown' | 'json';
  /** 导出条数 */
  messageCount: number;
}

/** 角色显示名 */
const ROLE_LABEL: Record<string, string> = {
  user: '用户',
  assistant: '助手',
  tool: '工具',
  system: '系统',
};

/** 工具消息折叠预览长度 */
const TOOL_PREVIEW_MAX = 120;

/**
 * 导出会话
 *
 * @param messages 消息序列
 * @param options 导出选项
 * @returns 导出结论
 */
export function exportSession(
  messages: readonly ExportMessage[],
  options: SessionExportOptions = {},
): SessionExportResult {
  const format = options.format ?? 'markdown';
  const anonymize = options.anonymize ?? ((text: string) => text);

  const normalized = messages.map((message) => {
    const isTool = message.role === 'tool';
    const keepFull = options.includeToolContent === true || !isTool;
    const content = keepFull
      ? message.content
      : `${message.content.slice(0, TOOL_PREVIEW_MAX)}${message.content.length > TOOL_PREVIEW_MAX ? '…' : ''}`;
    return { ...message, content: anonymize(content) };
  });

  if (format === 'json') {
    return {
      format,
      messageCount: normalized.length,
      text: JSON.stringify(
        { title: options.title ? anonymize(options.title) : undefined, messages: normalized },
        null,
        2,
      ),
    };
  }

  const lines: string[] = [];
  lines.push(`# ${options.title ? anonymize(options.title) : '会话导出'}`);
  lines.push('');
  for (const message of normalized) {
    const label = ROLE_LABEL[message.role] ?? message.role;
    const stamp = message.at ? ` · ${new Date(message.at).toISOString()}` : '';
    lines.push(`## ${label}${stamp}`);
    lines.push('');
    lines.push(message.content);
    lines.push('');
  }
  return { format, messageCount: normalized.length, text: lines.join('\n').trimEnd() };
}

/**
 * 导出会话片段（按消息下标区间）
 *
 * @param messages 消息序列
 * @param range 起止下标（含起、不含止）
 * @param options 导出选项
 * @returns 导出结论
 */
export function exportSessionSlice(
  messages: readonly ExportMessage[],
  range: { start: number; end: number },
  options: SessionExportOptions = {},
): SessionExportResult {
  const start = Math.max(0, Math.min(range.start, messages.length));
  const end = Math.max(start, Math.min(range.end, messages.length));
  return exportSession(messages.slice(start, end), options);
}
