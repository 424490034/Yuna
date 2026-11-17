/**
 * Kokoro 文本分片
 *
 * 口径：优先按行与句末标点切分，超长句按上限硬切，保持原顺序。
 */

/** 单片最大字符数 */
export const KOKORO_MAX_CHUNK_CHARS = 180;

/**
 * 将文本切分为句子分片
 * @param text 原始文本
 * @param maxChars 单片最大字符数
 * @returns 分片列表
 */
export function splitKokoroChunks(
  text: string,
  maxChars = KOKORO_MAX_CHUNK_CHARS,
): string[] {
  const chunks: string[] = [];
  let buffer = '';
  const flush = (): void => {
    const value = buffer.trim();
    if (value) {
      chunks.push(value);
    }
    buffer = '';
  };
  for (const line of text.split(/\r?\n/)) {
    const sentences = line.match(/[^。！？!?.]+[。！？!?.]?/g) ?? [];
    for (const raw of sentences) {
      const sentence = raw.trim();
      if (!sentence) {
        continue;
      }
      // info 超长句先冲刷缓冲区，再按上限硬切
      if (sentence.length > maxChars) {
        flush();
        for (let start = 0; start < sentence.length; start += maxChars) {
          const piece = sentence.slice(start, start + maxChars).trim();
          if (piece) {
            chunks.push(piece);
          }
        }
        continue;
      }
      if (buffer.length + sentence.length > maxChars) {
        flush();
      }
      // info 保留英文句间空格；中文无前置空白时不额外插入
      if (buffer && /^\s/.test(raw)) {
        buffer += ' ';
      }
      buffer += sentence;
    }
    flush();
  }
  return chunks;
}
