/**
 * 会话文稿导出：把会话消息装配为 DOCX / XLSX / PPTX 字节
 *
 * 口径：
 * - DOCX：会话标题 + 每条消息一个二级标题与正文段落；
 * - XLSX：单表「会话」，列为角色、内容、时间；
 * - PPTX：首屏会话标题，之后每条消息一页（要点按行拆分并截断）。
 */

import { buildDocx, type DocxBlock } from './docxBuildCore';
import { buildXlsx } from './xlsxBuildCore';
import { buildPptx, type PptxSlide } from './pptxBuildCore';
import {
  parseAgentAssistantPayload,
  type AgentAssistantToolPart,
} from '../chat/structuredAssistantCore';
import type { HtmlSessionMessage, HtmlSessionToolCall } from './htmlBuildCore';

/** 导出消息最小形态 */
export interface SessionDocMessage {
  /** 角色 */
  role: string;
  /** 正文 */
  content: string;
  /** 时间戳（可选） */
  at?: number;
}

/** 导出前统一脱敏消息正文与标题 */
export function anonymizeDocMessages(
  messages: readonly SessionDocMessage[],
  anonymize: (text: string) => string,
): SessionDocMessage[] {
  return messages.map((message) => ({ ...message, content: anonymize(message.content) }));
}

/**
 * 工具参数转展示文本
 *
 * @param args 参数对象
 * @returns 缩进 JSON 文本
 */
function toToolInputText(args: Record<string, unknown>): string {
  try {
    return JSON.stringify(args, null, 2) ?? '';
  } catch {
    return '';
  }
}

/**
 * 工具结果转展示文本
 *
 * @param part 工具块
 * @returns 文本与结构化结果合并后的展示文本
 */
function toToolResultText(part: AgentAssistantToolPart): string {
  const chunks: string[] = [];
  if (part.result.length > 0) {
    chunks.push(part.result);
  }
  const structured = part.resultStructured;
  if (typeof structured === 'string') {
    if (structured.length > 0 && structured !== part.result) {
      chunks.push(structured);
    }
  } else if (Array.isArray(structured)) {
    for (const block of structured) {
      if (block.type === 'text') {
        chunks.push(block.text);
      } else if (block.type === 'image') {
        chunks.push('[图片输出]');
      } else {
        chunks.push(`[工具引用] ${block.tool_name}`);
      }
    }
  }
  return chunks.join('\n');
}

/**
 * 导出消息转 HTML 渲染消息
 *
 * 结构化助手载荷拆分为正文与工具调用；非结构化消息保持原正文。
 *
 * @param messages 导出消息
 * @returns HTML 渲染消息
 */
export function toHtmlSessionMessages(
  messages: readonly SessionDocMessage[],
): HtmlSessionMessage[] {
  return messages.map((message) => {
    if (message.role !== 'assistant') {
      return { ...message };
    }
    const parsed = parseAgentAssistantPayload(message.content);
    if (!parsed) {
      return { ...message };
    }
    const texts: string[] = [];
    const toolCalls: HtmlSessionToolCall[] = [];
    for (const part of parsed.parts) {
      if (part.type === 'text') {
        texts.push(part.text);
      } else {
        toolCalls.push({
          name: part.name,
          input: toToolInputText(part.args),
          output: toToolResultText(part),
          success: part.success,
        });
      }
    }
    return {
      role: message.role,
      content: texts.join('\n\n'),
      ...(message.at ? { at: message.at } : {}),
      ...(toolCalls.length > 0 ? { toolCalls } : {}),
    };
  });
}

/** 角色显示名 */
const ROLE_LABEL: Record<string, string> = {
  user: '用户',
  assistant: '助手',
  tool: '工具',
  system: '系统',
};

/** 单条要点最大长度 */
const BULLET_MAX = 120;

/** 每页最大要点数 */
const BULLETS_PER_SLIDE = 8;

/**
 * 生成会话 DOCX
 *
 * @param messages 消息
 * @param title 标题
 * @returns docx 字节
 */
export function buildSessionDocx(
  messages: readonly SessionDocMessage[],
  title: string,
): Buffer {
  const blocks: DocxBlock[] = [{ type: 'heading', level: 1, text: title }];
  messages.forEach((message, index) => {
    const label = ROLE_LABEL[message.role] ?? message.role;
    blocks.push({ type: 'heading', level: 2, text: `${label} ${index + 1}` });
    blocks.push({ type: 'paragraph', text: message.content.trim() || '（空）' });
  });
  return buildDocx(blocks, { title });
}

/**
 * 生成会话 XLSX
 *
 * @param messages 消息
 * @param title 标题（写入工作簿属性）
 * @returns xlsx 字节
 */
export function buildSessionXlsx(
  messages: readonly SessionDocMessage[],
  title: string,
): Buffer {
  const rows: Array<Array<string | number>> = [['角色', '内容', '时间']];
  for (const message of messages) {
    rows.push([
      ROLE_LABEL[message.role] ?? message.role,
      message.content,
      message.at ? new Date(message.at).toISOString() : '',
    ]);
  }
  return buildXlsx(
    [{ name: '会话', rows, header: true, columnWidths: [10, 100, 24] }],
    { title },
  );
}

/** 正文拆为要点行 */
function toBullets(content: string): string[] {
  return content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .slice(0, BULLETS_PER_SLIDE)
    .map((line) => (line.length > BULLET_MAX ? `${line.slice(0, BULLET_MAX)}…` : line));
}

/**
 * 生成会话 PPTX
 *
 * @param messages 消息
 * @param title 标题
 * @returns pptx 字节
 */
export function buildSessionPptx(
  messages: readonly SessionDocMessage[],
  title: string,
): Buffer {
  const slides: PptxSlide[] = [{ title }];
  messages.forEach((message, index) => {
    const label = ROLE_LABEL[message.role] ?? message.role;
    const bullets = toBullets(message.content);
    slides.push({
      title: `${label} ${index + 1}`,
      ...(bullets.length > 0 ? { bullets } : {}),
    });
  });
  return buildPptx(slides, { title });
}
