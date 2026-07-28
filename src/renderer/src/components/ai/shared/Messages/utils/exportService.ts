// info 消息导出服务 - 纯函数，将消息转换为 Markdown 格式
import type { YuanUIMessage } from '../../types/message';
import type { YuanMessagePart } from '../../types/parts';
import type { MessageExportView } from './messageSelection';
import { extractTextContent } from './messageExtractors';

// info 导出选项
export interface ExportMarkdownOptions {
  // info 是否包含思维链内容
  includeReasoning?: boolean;
  // info 是否显示模型名称
  showModelName?: boolean;
}

// info 互斥锁状态 - 防止并发导出
let exportState = false;

// info 获取导出状态
export function getExportState(): boolean {
  return exportState;
}

// info 设置导出状态
export function setExportingState(isExporting: boolean): void {
  exportState = isExporting;
}

/**
 * removeSpecialCharactersForFileName - 移除文件名中的非法字符。
 */
export function removeSpecialCharactersForFileName(name: string): string {
  // info 移除 Windows 文件名非法字符
  const ILLEGAL_CHARS = /[<>:"/\\|?*]/g;
  // info 移除 ASCII 控制字符（0x00-0x1f），用 charCodeAt 判断避免正则控制字符 lint
  const filtered = name.replace(ILLEGAL_CHARS, '');
  const chars = Array.from(filtered).filter((ch) => {
    const code = ch.charCodeAt(0);
    return code > 0x1f;
  });
  return chars.join('').trim() || 'export';
}

/**
 * getMessageTitle - 从消息内容生成导出文件名标题。
 */
export function getMessageTitle(message: MessageExportView): string {
  const text = extractTextContent(message.parts, message.content);
  if (text) {
    // info 截取前 30 个字符作为标题
    const title = text.slice(0, 30).replace(/\n/g, ' ').trim();
    if (title) return title;
  }
  // info 降级为时间戳
  const date = new Date(message.createdAt);
  const timestamp = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}${String(date.getHours()).padStart(2, '0')}${String(date.getMinutes()).padStart(2, '0')}`;
  return timestamp;
}

/**
 * extractReasoningContent - 从 parts 中提取思维链文本。
 */
function extractReasoningContent(parts: YuanMessagePart[]): string {
  return parts
    .filter(
      (part): part is Extract<YuanMessagePart, { type: 'reasoning' }> =>
        part.type === 'reasoning',
    )
    .map((part) => part.text)
    .filter(Boolean)
    .join('\n');
}

/**
 * formatRoleHeader - 格式化角色头部标题。
 */
function formatRoleHeader(role: string): string {
  switch (role) {
    case 'user':
      return '## User';
    case 'assistant':
      return '## Assistant';
    case 'system':
      return '## System';
    default:
      return `## ${role}`;
  }
}

/**
 * messageToMarkdown - 将单条消息转换为 Markdown 格式。
 */
export function messageToMarkdown(
  message: MessageExportView,
  options: ExportMarkdownOptions = {},
): string {
  const sections: string[] = [];

  // info 角色头部
  sections.push(formatRoleHeader(message.role));

  // info 思维链内容（可选）
  if (options.includeReasoning) {
    const reasoning = extractReasoningContent(message.parts);
    if (reasoning) {
      sections.push(
        '<details><summary>💭 思维链</summary>\n\n' +
          reasoning +
          '\n\n</details>',
      );
    }
  }

  // info 正文内容
  const content = extractTextContent(message.parts, message.content);
  if (content) {
    sections.push(content);
  }

  return sections.join('\n\n');
}

/**
 * messagesToMarkdown - 将多条消息合并为 Markdown 格式。
 */
export function messagesToMarkdown(
  messages: MessageExportView[],
  options: ExportMarkdownOptions = {},
): string {
  return messages
    .map((message) => messageToMarkdown(message, options))
    .join('\n\n---\n\n');
}

/**
 * createMessageExportView - 从消息和 parts 创建导出视图。
 */
export function createExportView(
  message: YuanUIMessage,
  parts: YuanMessagePart[],
): MessageExportView {
  return {
    id: message.id,
    role: message.role,
    content: message.content,
    parts,
    createdAt: message.createdAt,
  };
}
