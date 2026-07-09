// info 文本分块器：将长文本按 chunkSize 分割为重叠的文本块
// info 分割策略：按段落（\n\n）分割，再按字符数合并，确保语义完整性

// info 估算文本的 token 数（简单按字符数/2 估算）
function estimateTokens(text: string): number {
  return Math.ceil(text.length / 2);
}

// info 将文本按自然段落分割
function splitIntoParagraphs(text: string): string[] {
  return text
    .split(/\n\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
}

// info 文本分块结果
export interface TextChunk {
  content: string;
  tokenCount: number;
  chunkIndex: number;
}

// info 将长文本分割为指定大小的重叠块
// info chunkSize: 每块最大字符数，chunkOverlap: 相邻块重叠字符数
export function chunkText(
  text: string,
  chunkSize = 1024,
  chunkOverlap = 200,
): TextChunk[] {
  if (!text || text.trim().length === 0) {
    return [];
  }

  const paragraphs = splitIntoParagraphs(text);

  // info 对于超长段落（超过 chunkSize），进一步按句子分割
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

  // info 合并 segments 为指定大小的 chunk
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
        tokenCount: estimateTokens(currentChunk),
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
      tokenCount: estimateTokens(currentChunk),
      chunkIndex,
    });
  }

  return chunks;
}
