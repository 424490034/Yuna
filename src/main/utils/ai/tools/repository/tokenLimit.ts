// info Token 限制精炼工具
// info 对已分块的文本进行 token 计数感知的精炼，确保每块不超过 maxTokens
// info 参考 cherry-studio src/main/features/knowledge/utils/indexing/tokenLimit.ts
// info 适配 yuan-platform 的 TextChunk 类型

import type { TextChunk } from './TextChunker'

/** Token 限制精炼选项 */
export interface TokenLimitRefineOptions {
  /** 每块最大 token 数 */
  maxTokens: number
  /** 相邻块最大重叠 token 数 */
  overlapTokens: number
  /** token 计数函数 */
  countTokens: (text: string) => Promise<number>
}

interface TextRange {
  start: number
  end: number
  text: string
}

const BOUNDARY_MIN_RATIO = 0.5
const PREFERRED_BOUNDARIES = ['\n\n', '\n', '。', '！', '？', '. ', '! ', '? ', '；', '; ', '，', ', ', ' ']

/**
 * 对分块结果进行 token 计数感知的精炼
 * 将超出 maxTokens 的块进一步分割
 */
export async function refineChunksByTokenLimit(
  contentText: string,
  chunks: TextChunk[],
  options: TokenLimitRefineOptions,
): Promise<TextChunk[]> {
  const maxTokens = Math.max(1, Math.floor(options.maxTokens))
  const overlapTokens = Math.max(0, Math.min(Math.floor(options.overlapTokens), maxTokens - 1))
  const result: TextChunk[] = []

  const pushChunk = (range: TextRange, index: number) => {
    result.push({
      content: range.text,
      estimatedTokens: Math.ceil(range.text.length / 2),
      chunkIndex: index,
    })
  }

  let outputIndex = 0

  for (const chunk of chunks) {
    // 在 contentText 中定位当前 chunk 的字符区间
    const charStart = contentText.indexOf(chunk.content)
    if (charStart === -1) {
      // 未找到直接追加
      result.push({ ...chunk, chunkIndex: outputIndex++ })
      continue
    }
    const charEnd = charStart + chunk.content.length

    if ((await options.countTokens(chunk.content)) <= maxTokens) {
      pushChunk({ start: charStart, end: charEnd, text: chunk.content }, outputIndex++)
      continue
    }

    for (const range of await splitChunkByTokenLimit(
      contentText,
      { charStart, charEnd, text: chunk.content },
      maxTokens,
      overlapTokens,
      options.countTokens,
    )) {
      pushChunk(range, outputIndex++)
    }
  }

  return result
}

interface ChunkRef {
  charStart: number
  charEnd: number
  text: string
}

async function splitChunkByTokenLimit(
  contentText: string,
  chunk: ChunkRef,
  maxTokens: number,
  overlapTokens: number,
  countTokens: (text: string) => Promise<number>,
): Promise<TextRange[]> {
  const ranges: TextRange[] = []
  let cursor = chunk.charStart

  while (cursor < chunk.charEnd) {
    const end = await findTokenLimitedEnd(contentText, cursor, chunk.charEnd, maxTokens, countTokens)
    const range = trimRange(contentText, cursor, end)
    if (range) {
      ranges.push(range)
    }

    if (end >= chunk.charEnd) break

    const nextCursor =
      range && overlapTokens > 0
        ? await findOverlapStart(contentText, range.start, range.end, overlapTokens, countTokens)
        : end
    cursor = nextCursor > cursor ? nextCursor : end
  }

  return ranges
}

async function findTokenLimitedEnd(
  contentText: string,
  start: number,
  limit: number,
  maxTokens: number,
  countTokens: (text: string) => Promise<number>,
): Promise<number> {
  const full = trimRange(contentText, start, limit)
  if (full && (await countTokens(full.text)) <= maxTokens) {
    return limit
  }

  let low = start + 1
  let high = limit
  let best = start + 1
  while (low <= high) {
    const mid = Math.floor((low + high) / 2)
    const candidate = trimRange(contentText, start, mid)
    if (!candidate || (await countTokens(candidate.text)) <= maxTokens) {
      best = mid
      low = mid + 1
    } else {
      high = mid - 1
    }
  }

  return findPreferredBoundary(contentText, start, best)
}

function findPreferredBoundary(contentText: string, start: number, hardEnd: number): number {
  const minEnd = start + Math.max(1, Math.floor((hardEnd - start) * BOUNDARY_MIN_RATIO))
  for (const boundary of PREFERRED_BOUNDARIES) {
    const index = contentText.lastIndexOf(boundary, hardEnd - boundary.length)
    if (index >= minEnd && index >= start) {
      return index + boundary.length
    }
  }
  return hardEnd
}

async function findOverlapStart(
  contentText: string,
  start: number,
  end: number,
  overlapTokens: number,
  countTokens: (text: string) => Promise<number>,
): Promise<number> {
  let low = start
  let high = end
  let best = end
  while (low <= high) {
    const mid = Math.floor((low + high) / 2)
    const candidate = trimRange(contentText, mid, end)
    if (!candidate || (await countTokens(candidate.text)) <= overlapTokens) {
      best = mid
      high = mid - 1
    } else {
      low = mid + 1
    }
  }
  return best
}

function trimRange(contentText: string, start: number, end: number): TextRange | null {
  let trimmedStart = start
  let trimmedEnd = end
  while (trimmedStart < trimmedEnd && /\s/.test(contentText[trimmedStart])) {
    trimmedStart += 1
  }
  while (trimmedEnd > trimmedStart && /\s/.test(contentText[trimmedEnd - 1])) {
    trimmedEnd -= 1
  }
  if (trimmedStart >= trimmedEnd) return null
  return {
    start: trimmedStart,
    end: trimmedEnd,
    text: contentText.slice(trimmedStart, trimmedEnd),
  }
}
