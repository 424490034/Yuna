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
