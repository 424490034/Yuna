/**
 * markdownBlocks - Markdown 块级编辑工具函数
 *
 * 实现 Typora 风格的块编辑：将 Markdown 内容按空行分割为独立的块，
 * 每个块可单独处于编辑或预览状态。
 */

/**
 * Markdown 块数据结构
 * @property id - 块唯一标识
 * @property content - 块内容
 * @property isEditing - 是否处于编辑状态
 */
export interface MarkdownBlock {
  id: string;
  content: string;
  isEditing: boolean;
}

/** 计数器，用于生成唯一 ID */
let idCounter = 0;

/**
 * 生成块唯一 ID
 * 使用时间戳 + 递增计数器确保唯一性
 */
export function generateId(): string {
  idCounter += 1;
  return `mb-${Date.now()}-${idCounter}`;
}

/**
 * 解析 Markdown 内容为块数组
 * 按连续空行（\n\n）分割，首个块默认进入编辑状态
 *
 * @param content - 原始 Markdown 字符串
 * @returns MarkdownBlock[] 块数组
 */
export function parseBlocks(content: string): MarkdownBlock[] {
  // 空内容返回单个空块（编辑状态）
  if (!content || content.trim() === '') {
    return [{ id: generateId(), content: '', isEditing: true }];
  }

  // 按空行分割（忽略首尾空白）
  const parts = content.split(/\n\s*\n/);

  return parts.map((part, index) => ({
    id: generateId(),
    content: part,
    isEditing: index === 0,
  }));
}

/**
 * 序列化块数组为 Markdown 字符串
 * 各块内容间以双换行分隔
 *
 * @param blocks - MarkdownBlock[] 块数组
 * @returns 完整的 Markdown 字符串
 */
export function serializeBlocks(blocks: MarkdownBlock[]): string {
  return blocks.map((b) => b.content).join('\n\n');
}
