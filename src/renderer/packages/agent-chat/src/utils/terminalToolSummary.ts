/**
 * 终端工具参数摘要：按动作展示会话与命令正文。
 * write 动作的命令正文在 data 字段；旧实现只读 label/command，导致命令卡片摘要为空。
 */

/** 摘要正文最大字符数（超出截断，完整内容仍可在展开详情查看） */
const TERMINAL_SUMMARY_TEXT_LIMIT = 100;

/** 会话 id 展示前缀长度（完整 id 在展开详情可见） */
const TERMINAL_SESSION_PREFIX_LENGTH = 8;

/** 读取摘要正文：命令优先，其次写入数据、标题、配置 id */
function readTerminalPayload(args: Record<string, unknown>): string {
  const candidates = [args.command, args.data, args.title, args.profile_id];
  for (const value of candidates) {
    if (typeof value === 'string' && value.trim()) {
      return value;
    }
  }
  return '';
}

/** 生成终端工具单行摘要（动作 + 会话前缀 + 命令/数据正文） */
export function summarizeTerminalArgs(args: Record<string, unknown>): string {
  const action = typeof args.action === 'string' ? args.action.trim() : '';
  const sessionId = typeof args.session_id === 'string' ? args.session_id.trim() : '';
  const payload = readTerminalPayload(args).replace(/\s+/g, ' ').trim();
  const head = [
    action,
    sessionId ? `#${sessionId.slice(0, TERMINAL_SESSION_PREFIX_LENGTH)}` : '',
  ]
    .filter(Boolean)
    .join(' ');
  const body =
    payload.length > TERMINAL_SUMMARY_TEXT_LIMIT
      ? `${payload.slice(0, TERMINAL_SUMMARY_TEXT_LIMIT)}…`
      : payload;
  return [head, body].filter(Boolean).join(' ');
}
