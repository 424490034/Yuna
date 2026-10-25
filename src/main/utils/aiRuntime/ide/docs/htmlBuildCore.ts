/**
 * 会话 HTML 导出构建
 *
 * 口径：
 * - 输出单文件 HTML，内联样式，可直接由浏览器打开或分享；
 * - 文本按消息分段保留换行，不引入外部资源；
 * - 只做文本转义，不做脱敏（脱敏由调用方在传入前完成）。
 */

/** 会话消息（已脱敏） */
export interface HtmlSessionMessage {
  /** 角色 */
  role: string;
  /** 内容 */
  content: string;
  /** 时间戳（毫秒，可选） */
  at?: number;
}

/** 角色显示名 */
const ROLE_LABEL: Record<string, string> = {
  user: '用户',
  assistant: '助手',
  tool: '工具',
  system: '系统',
};

/** HTML 文本转义 */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 内容按行拆分为段落 */
function toParagraphs(content: string): string[] {
  const lines = content.split(/\r?\n/);
  return lines.length > 0 ? lines : [''];
}

/**
 * 生成会话 HTML
 *
 * @param messages 消息
 * @param title 标题
 * @returns HTML 文本
 */
export function buildSessionHtml(
  messages: readonly HtmlSessionMessage[],
  title: string,
): string {
  const safeTitle = escapeHtml(title || '会话导出');
  const sections = messages
    .map((message) => {
      const label = ROLE_LABEL[message.role] ?? message.role;
      const stamp = message.at ? new Date(message.at).toISOString() : '';
      const paragraphs = toParagraphs(message.content)
        .map((line) => `<p>${escapeHtml(line) || '&nbsp;'}</p>`)
        .join('\n');
      return [
        '<section class="message">',
        `<h2><span class="role">${escapeHtml(label)}</span>${stamp ? `<span class="time">${escapeHtml(stamp)}</span>` : ''}</h2>`,
        paragraphs,
        '</section>',
      ].join('\n');
    })
    .join('\n');

  return [
    '<!DOCTYPE html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    `<title>${safeTitle}</title>`,
    '<style>',
    ':root { color-scheme: light dark; }',
    'body { margin: 0; padding: 32px 16px; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; line-height: 1.7; }',
    'main { max-width: 860px; margin: 0 auto; }',
    'h1 { font-size: 26px; margin: 0 0 24px; }',
    '.message { border: 1px solid rgba(127, 127, 127, 0.28); border-radius: 12px; padding: 16px 18px; margin-bottom: 16px; }',
    '.message h2 { display: flex; gap: 12px; align-items: baseline; font-size: 14px; margin: 0 0 10px; }',
    '.role { font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; }',
    '.time { font-size: 12px; opacity: 0.6; }',
    '.message p { margin: 0 0 8px; white-space: pre-wrap; overflow-wrap: anywhere; }',
    '.message p:last-child { margin-bottom: 0; }',
    '</style>',
    '</head>',
    '<body>',
    '<main>',
    `<h1>${safeTitle}</h1>`,
    sections,
    '</main>',
    '</body>',
    '</html>',
  ].join('\n');
}
