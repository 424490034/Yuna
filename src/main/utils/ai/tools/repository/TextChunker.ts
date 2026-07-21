// info 文本分块器：将长文本按 chunkSize 分割为重叠的文本块
// info 支持 structured（Markdown 结构感知）和 delimiter（分隔符）两种策略

import type { ChunkStrategy } from '../../../nodeServer/types/ai/knowledgeType';

// info 预编译正则（性能优化）
const CHINESE_REGEX = /[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g;
const ENGLISH_WORD_REGEX = /[a-zA-Z]+/g;
const NUMBER_REGEX = /\d+/g;
const PUNCTUATION_REGEX = /[^\w\s\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g;

// info 估算文本的 token 数量（比简单的 length/2 更准确）
// info 中文约 1.5 tokens/字，英文约 0.25 tokens/字符，标点约 0.5 tokens/个
function estimateTokens(text: string): number {
  let tokens = 0;

  // info 中文字符：约 1.5 tokens/字
  const chineseChars = text.match(CHINESE_REGEX);
  tokens += (chineseChars?.length || 0) * 1.5;

  // info 英文单词：约 1.3 tokens/词
  const englishWords = text.match(ENGLISH_WORD_REGEX);
  tokens += (englishWords?.length || 0) * 1.3;

  // info 数字：约 0.6 tokens/数字
  const numbers = text.match(NUMBER_REGEX);
  tokens += (numbers?.join('').length || 0) * 0.6;

  // info 标点：约 0.5 tokens/个
  const punctuations = text.match(PUNCTUATION_REGEX);
  tokens += (punctuations?.length || 0) * 0.5;

  // info 空白字符：忽略
  // info 额外的缓冲：10%
  tokens *= 1.1;

  return Math.ceil(tokens);
}

// info 将文本按自然段落分割
function splitIntoParagraphs(text: string): string[] {
  return text
    .split(/\n\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
}

// info 文本分块结果
// info estimatedTokens 为估算值，非精确 token 计数
export interface TextChunk {
  content: string;
  estimatedTokens: number;
  chunkIndex: number;
}

// info 将 segments 按 chunkSize 和 chunkOverlap 合并为最终块
function mergeSegments(
  segments: string[],
  chunkSize: number,
  chunkOverlap: number,
): TextChunk[] {
  const chunks: TextChunk[] = [];
  let chunkIndex = 0;
  let currentChunk = '';
  let overlapBuffer = '';

  for (const segment of segments) {
    const candidate = currentChunk
      ? currentChunk + '\n\n' + segment
      : segment;

    if (candidate.length > chunkSize && currentChunk.length > 0) {
      // info 当前块已满，保存并开始新块
      chunks.push({
        content: currentChunk,
        estimatedTokens: estimateTokens(currentChunk),
        chunkIndex: chunkIndex++,
      });

      // info 计算重叠区域
      if (chunkOverlap > 0 && currentChunk.length > chunkOverlap) {
        overlapBuffer = currentChunk.slice(-chunkOverlap);
        currentChunk = overlapBuffer + '\n\n' + segment;
      } else {
        currentChunk = segment;
      }
    } else {
      currentChunk = candidate;
    }
  }

  // info 保存最后一块
  if (currentChunk.trim().length > 0) {
    chunks.push({
      content: currentChunk,
      estimatedTokens: estimateTokens(currentChunk),
      chunkIndex,
    });
  }

  return chunks;
}

// info 将段落列表按 chunkSize 进一步分割（超长段落按句子拆分）
function splitLongParagraphs(
  paragraphs: string[],
  chunkSize: number,
): string[] {
  const segments: string[] = [];
  for (const para of paragraphs) {
    if (para.length > chunkSize) {
      // info 按句号、问号、感叹号分割超长段落
      const sentences = para.split(/(?<=[。！？.!?])\s*/);
      let current = '';
      for (const sentence of sentences) {
        if (current.length + sentence.length > chunkSize && current.length > 0) {
          segments.push(current.trim());
          current = sentence;
        } else {
          current += sentence;
        }
      }
      if (current.trim().length > 0) {
        segments.push(current.trim());
      }
    } else {
      segments.push(para);
    }
  }
  return segments;
}

// info 结构化策略：按 Markdown 标题（##）划分子文档，再按段落分块
// info 确保分块不跨越 Markdown 章节边界，保持语义完整性
function chunkByStructured(
  text: string,
  chunkSize: number,
  chunkOverlap: number,
): TextChunk[] {
  // info 按 ## 标题分割为子文档（保留标题作为上下文）
  const sections = text.split(/(?=^#{1,3}\s)/m);

  const allChunks: TextChunk[] = [];
  let globalIndex = 0;

  for (const section of sections) {
    if (!section.trim()) continue;

    const paragraphs = splitIntoParagraphs(section);

    if (paragraphs.length === 0) {
      // info 无段落内容（如纯标题），作为独立块
      if (section.trim().length > 0) {
        allChunks.push({
          content: section.trim(),
          estimatedTokens: estimateTokens(section.trim()),
          chunkIndex: globalIndex++,
        });
      }
      continue;
    }

    const segments = splitLongParagraphs(paragraphs, chunkSize);

    // info 每个子文档内的段落按 chunkSize 合并
    const sectionChunks = mergeSegments(segments, chunkSize, chunkOverlap);

    // info 重新编号
    for (const chunk of sectionChunks) {
      allChunks.push({
        ...chunk,
        chunkIndex: globalIndex++,
      });
    }
  }

  return allChunks;
}

// info 分隔符策略：按指定分隔符拆分文本，再合并为指定大小的块
function chunkByDelimiter(
  text: string,
  chunkSize: number,
  chunkOverlap: number,
  separator: string,
): TextChunk[] {
  // info 转义正则特殊字符
  const escapedSep = separator.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(escapedSep));

  const segments = parts
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  if (segments.length === 0) {
    return [];
  }

  const processedSegments = splitLongParagraphs(segments, chunkSize);

  return mergeSegments(processedSegments, chunkSize, chunkOverlap);
}

// info 将长文本分割为指定大小的重叠块
// info strategy: 分块策略（structured 按 Markdown 结构 / delimiter 按分隔符）
// info chunkSize: 每块最大字符数，chunkOverlap: 相邻块重叠字符数
// info separator: 分隔符策略时的分隔字符串，默认 \n\n（段落）
export function chunkText(
  text: string,
  chunkSize = 1024,
  chunkOverlap = 200,
  strategy: ChunkStrategy = 'structured',
  separator = '\n\n',
): TextChunk[] {
  if (!text || text.trim().length === 0) {
    return [];
  }

  if (strategy === 'delimiter') {
    return chunkByDelimiter(text, chunkSize, chunkOverlap, separator);
  }

  // info 默认使用 structured 策略
  if (strategy === 'structured') {
    return chunkByStructured(text, chunkSize, chunkOverlap);
  }

  // info 回退：按段落分割（兼容旧行为）
  const paragraphs = splitIntoParagraphs(text);
  const segments = splitLongParagraphs(paragraphs, chunkSize);
  return mergeSegments(segments, chunkSize, chunkOverlap);
}
