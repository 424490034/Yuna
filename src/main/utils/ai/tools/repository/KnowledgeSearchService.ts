import { AIKnowledgeStore } from '../../../nodeServer/store/ai/knowledge';
import type {
  AIKnowledgeModel,
  AIKnowledgeChunk,
  AIKnowledgeItem,
} from '../../../nodeServer/types/ai/knowledgeType';

// info 搜索输出项
export interface KnowledgeSearchOutputItem {
  chunkId: string;
  content: string;
  score: number;
  rank: number;
  itemName: string;
  itemPath: string;
  knowledgeBaseName: string;
}

// info 搜索结果
export type KnowledgeSearchOutput = {
  results: KnowledgeSearchOutputItem[];
};

// info 内部搜索结果（含原始数据）
interface SearchResultInternal {
  chunk: AIKnowledgeChunk;
  similarity: number;
  keywordScore: number;
  item: AIKnowledgeItem;
}

// info RRF 合并后的中间结果
interface RrfMergedResult {
  chunk: AIKnowledgeChunk;
  item: AIKnowledgeItem;
  score: number;
}

// info 将 Buffer 反序列化为 Float32Array
function bufferToVector(buffer: Buffer): number[] {
  const floatArray = new Float32Array(buffer.buffer, buffer.byteOffset, buffer.length / 4);
  return Array.from(floatArray);
}

// info 计算两个向量的余弦相似度
function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }

  const denominator = Math.sqrt(normA) * Math.sqrt(normB);
  if (denominator === 0) {
    return 0;
  }

  return dot / denominator;
}

// info 计算关键词匹配分数（基于查询词在内容中的出现频率）
function keywordMatchScore(content: string, query: string): number {
  if (!query.trim()) {
    return 0;
  }

  const lowerContent = content.toLowerCase();
  const lowerQuery = query.toLowerCase();
  const terms = lowerQuery.split(/\s+/).filter((t) => t.length > 0);

  if (terms.length === 0) {
    return 0;
  }

  let totalMatches = 0;
  for (const term of terms) {
    // info 统计每个词的出现次数
    let pos = 0;
    while ((pos = lowerContent.indexOf(term, pos)) !== -1) {
      totalMatches++;
      pos += term.length;
    }
  }

  // info 归一化：匹配词数 / (内容长度 / 100)，避免长内容天然高分
  const normalizedContentLength = Math.max(lowerContent.length / 100, 1);
  return Math.min(totalMatches / normalizedContentLength, 1);
}

// info RRF (Reciprocal Rank Fusion) 合并两个排序列表
function rrfMerge(
  vectorResults: SearchResultInternal[],
  keywordResults: SearchResultInternal[],
  k = 60,
): RrfMergedResult[] {
  const scoreMap = new Map<string, number>();

  vectorResults.forEach((r, i) => {
    scoreMap.set(r.chunk.id, 1 / (k + i + 1));
  });

  keywordResults.forEach((r, i) => {
    const prev = scoreMap.get(r.chunk.id) ?? 0;
    scoreMap.set(r.chunk.id, prev + 1 / (k + i + 1));
  });

  const merged: RrfMergedResult[] = [];
  for (const [chunkId, score] of scoreMap) {
    const vr = vectorResults.find((r) => r.chunk.id === chunkId);
    const kr = keywordResults.find((r) => r.chunk.id === chunkId);
    const entry = vr ?? kr;
    if (entry) {
      merged.push({
        chunk: entry.chunk,
        item: entry.item,
        score: Number(score.toFixed(4)),
      });
    }
  }

  return merged.sort((a, b) => b.score - a.score);
}

// info 知识库搜索服务
class KnowledgeSearchServiceClass {
  // info 根据名称查找知识库（模糊匹配）
  public async findKnowledgeBase(name: string): Promise<AIKnowledgeModel | null> {
    const { list } = await AIKnowledgeStore.getKnowledgeList(1, 1000);
    const normalized = name.toLowerCase().trim();
    const found = list.find(
      (base) =>
        base.name.toLowerCase().trim() === normalized ||
        base.name.toLowerCase().trim().includes(normalized),
    );
    return found ?? null;
  }

  // info 获取所有已完成索引的知识库
  public async getIndexedKnowledgeBases(): Promise<AIKnowledgeModel[]> {
    const { list } = await AIKnowledgeStore.getKnowledgeList(1, 1000);
    return list.filter((base) => base.status === 'completed');
  }

  // info 向量搜索：基于余弦相似度
  private async vectorSearch(
    baseId: number,
    queryVector: number[],
    topK: number,
    threshold: number,
  ): Promise<SearchResultInternal[]> {
    const chunks = await AIKnowledgeStore.getAllChunksByBaseId(baseId);

    // info 获取对应的知识项
    const items = await AIKnowledgeStore.getItemsByBaseId(baseId);
    const itemMap = new Map<string, AIKnowledgeItem>();
    for (const item of items) {
      itemMap.set(item.id, item);
    }

    const scored: SearchResultInternal[] = [];

    for (const chunk of chunks) {
      if (!chunk.vector) {
        continue;
      }

      try {
        const vec = bufferToVector(chunk.vector);
        const similarity = cosineSimilarity(queryVector, vec);

        if (similarity >= threshold) {
          scored.push({
            chunk,
            similarity,
            keywordScore: 0,
            item: itemMap.get(chunk.itemId)!,
          });
        }
      } catch {
        // info 向量解析失败，跳过
      }
    }

    return scored.sort((a, b) => b.similarity - a.similarity).slice(0, topK);
  }

  // info 关键词搜索：基于 LIKE 匹配
  private async keywordSearch(
    baseId: number,
    query: string,
    topK: number,
  ): Promise<SearchResultInternal[]> {
    const chunks = await AIKnowledgeStore.getAllChunksByBaseId(baseId);

    const items = await AIKnowledgeStore.getItemsByBaseId(baseId);
    const itemMap = new Map<string, AIKnowledgeItem>();
    for (const item of items) {
      itemMap.set(item.id, item);
    }

    const terms = query.toLowerCase().split(/\s+/).filter((t) => t.length > 0);

    const scored: SearchResultInternal[] = [];
    for (const chunk of chunks) {
      const content = chunk.content.toLowerCase();
      // info 至少一个关键词匹配
      const hasMatch = terms.length === 0 || terms.some((term) => content.includes(term));
      if (!hasMatch) {
        continue;
      }

      const score = keywordMatchScore(chunk.content, query);
      scored.push({
        chunk,
        similarity: 0,
        keywordScore: score,
        item: itemMap.get(chunk.itemId)!,
      });
    }

    return scored.sort((a, b) => b.keywordScore - a.keywordScore).slice(0, topK);
  }

  // info 混合搜索：RRF 合并向量 + 关键词
  private async hybridSearch(
    baseId: number,
    query: string,
    queryVector: number[],
    topK: number,
    _alpha: number,
    threshold: number,
  ): Promise<SearchResultInternal[]> {
    // info 并行执行向量和关键词搜索（多取一些用于 RRF 合并）
    const [vectorResults, keywordResults] = await Promise.all([
      this.vectorSearch(baseId, queryVector, topK * 2, threshold),
      this.keywordSearch(baseId, query, topK),
    ]);

    const merged = rrfMerge(vectorResults, keywordResults).slice(0, topK);

    // info 将 RrfMergedResult 转为 SearchResultInternal
    return merged.map((r) => ({
      chunk: r.chunk,
      item: r.item,
      similarity: 0,
      keywordScore: r.score,
    }));
  }

  // info 主搜索入口
  public async search(params: {
    query: string;
    knowledgeBaseId: number;
    queryVector?: number[];
    topK?: number;
  }): Promise<KnowledgeSearchOutputItem[]> {
    const { query, knowledgeBaseId, queryVector, topK = 5 } = params;

    const base = await AIKnowledgeStore.getKnowledgeDetail(knowledgeBaseId);
    if (!base) {
      return [];
    }

    const threshold = base.threshold ?? 0.5;
    const documentCount = topK;
    const searchMode = base.searchMode ?? 'hybrid';
    const alpha = base.hybridAlpha ?? 0.7;

    let results: SearchResultInternal[] = [];

    if (searchMode === 'hybrid' && queryVector) {
      results = await this.hybridSearch(
        knowledgeBaseId,
        query,
        queryVector,
        documentCount,
        alpha,
        threshold,
      );
    } else if (searchMode === 'vector' && queryVector) {
      results = await this.vectorSearch(knowledgeBaseId, queryVector, documentCount, threshold);
    } else {
      // info 关键词搜索（未配置向量化时回退）
      results = await this.keywordSearch(knowledgeBaseId, query, documentCount);
    }

    // info 转换为输出格式
    const items = await AIKnowledgeStore.getItemsByBaseId(knowledgeBaseId);
    const itemMap = new Map<string, AIKnowledgeItem>();
    for (const item of items) {
      itemMap.set(item.id, item);
    }

    return results.map((r, index) => {
      const item = r.item || itemMap.get(r.chunk.itemId);
      return {
        chunkId: r.chunk.id,
        content: r.chunk.content,
        score: r.similarity || r.keywordScore,
        rank: index + 1,
        itemName: item?.name ?? 'unknown',
        itemPath: item?.path ?? 'unknown',
        knowledgeBaseName: base.name,
      };
    });
  }
}

export const KnowledgeSearchService = new KnowledgeSearchServiceClass();