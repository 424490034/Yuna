import { AIKnowledgeStore } from '../../../nodeServer/store/ai/knowledge';
import type {
  AIKnowledgeModel,
  AIKnowledgeChunk,
  AIKnowledgeItem,
} from '../../../nodeServer/types/ai/knowledgeType';
import type { KnowledgeSearchScoreKind } from '../../../nodeServer/types/ai/knowledgeType';
import { knowledgeIndexStoreCache } from './KnowledgeIndexStoreCache';
import { BM25 } from './BM25';
import { knowledgeRerankService } from './KnowledgeRerankService';
import { mmrRerank } from './knowledgeMmr';
import { normalizeBm25Scores } from './knowledgeBm25Score';
import { aiLogger } from '../../../logger';
import type { ILifecycle } from '../../../../../shared/types/lifecycle';

// info 搜索输出项
export interface KnowledgeSearchOutputItem {
  chunkId: string;
  content: string;
  score: number;
  scoreKind: KnowledgeSearchScoreKind;
  rank: number;
  itemName: string;
  itemPath: string;
  knowledgeBaseName: string;
  /** 知识库 ID */
  baseId: number;
  /** 知识项 ID */
  itemId: string;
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

// info 内部搜索过取因子：实际取 topK * OVERFETCH_FACTOR 条用于排序，再截断回 topK
const OVERFETCH_FACTOR = 5;
// info 内部搜索候选上限：最多取 CANDIDATE_CAP 条
const CANDIDATE_CAP = 200;

// info 知识库搜索服务
class KnowledgeSearchServiceClass implements ILifecycle {
  // info 生命周期：初始化，预加载索引存储缓存
  async init(): Promise<void> {
    aiLogger.info('[KnowledgeSearchService] 初始化完成');
  }

  // info 生命周期：销毁，清除缓存、关闭所有连接
  async destroy(): Promise<void> {
    await knowledgeIndexStoreCache.clear();
    aiLogger.info('[KnowledgeSearchService] 已销毁');
  }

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

  // info 将 KnowledgeIndexStore 的搜索结果包装为 SearchResultInternal
  private async enrichIndexResults(
    baseId: number,
    indexResults: Array<{ unitId: string; score: number }>,
    _topK: number,
  ): Promise<SearchResultInternal[]> {
    if (indexResults.length === 0) return [];

    const unitIds = indexResults.map((r) => r.unitId);
    const chunks = await AIKnowledgeStore.getChunksByUnitIds(unitIds);
    const chunkMap = new Map<string, AIKnowledgeChunk>();
    for (const chunk of chunks) {
      chunkMap.set(chunk.id, chunk);
    }

    // info 只加载匹配 chunk 的知识项，避免全量加载
    const itemIds = [...new Set(chunks.map((c) => c.itemId).filter(Boolean))];
    const items = itemIds.length > 0 ? await AIKnowledgeStore.getItemsByIds(itemIds) : [];
    const itemMap = new Map<string, AIKnowledgeItem>();
    for (const item of items) {
      itemMap.set(item.id, item);
    }

    const scored: SearchResultInternal[] = [];
    for (const ir of indexResults) {
      const chunk = chunkMap.get(ir.unitId);
      if (!chunk) continue;
      // info 分数统一为「越大越相关」的非负值：非有限值与负值归零，
      // info 避免 NaN/负分透传后污染阈值过滤与下游排序
      const score = Number.isFinite(ir.score) ? Math.max(0, ir.score) : 0;
      scored.push({
        chunk,
        similarity: score,
        keywordScore: score,
        item: itemMap.get(chunk.itemId)!,
      });
    }

    return scored;
  }

  // info 向量搜索：使用 KnowledgeIndexStore.search() 的 vector 模式（余弦相似度）
  // info threshold 为 0 表示不过滤（混合检索的候选召回阶段使用）
  private async vectorSearch(
    baseId: number,
    queryVector: number[],
    topK: number,
    threshold = 0,
  ): Promise<SearchResultInternal[]> {
    try {
      const indexStore = knowledgeIndexStoreCache.get(String(baseId));
      const indexResults = indexStore.search({
        query: '',
        mode: 'vector',
        topK: topK * 2,
        queryVector: new Float32Array(queryVector),
      });

      const enriched = await this.enrichIndexResults(baseId, indexResults, topK);
      const filtered =
        threshold > 0
          ? enriched.filter((r) => r.similarity >= threshold)
          : enriched;
      return filtered
        .sort((a, b) => b.similarity - a.similarity)
        .slice(0, topK);
    } catch {
      // info 向量索引不可用时回退到全表扫描
      const chunks = await AIKnowledgeStore.getAllChunksByBaseId(baseId);
      const items = await AIKnowledgeStore.getItemsByBaseId(baseId);
      const itemMap = new Map<string, AIKnowledgeItem>();
      for (const item of items) {
        itemMap.set(item.id, item);
      }

      const scored: SearchResultInternal[] = [];
      for (const chunk of chunks) {
        if (!chunk.vector) continue;
        try {
          const vec = bufferToVector(chunk.vector);
          const similarity = cosineSimilarity(queryVector, vec);
          if (threshold <= 0 || similarity >= threshold) {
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
  }

  // info FTS5 全文搜索：使用 KnowledgeIndexStore.search() 的 bm25 模式（trigram 分词器，支持 CJK）
  private async fts5Search(
    baseId: number,
    query: string,
    topK: number,
  ): Promise<SearchResultInternal[]> {
    try {
      const indexStore = knowledgeIndexStoreCache.get(String(baseId));
      const indexResults = indexStore.search({
        query,
        mode: 'bm25',
        topK,
      });
      return this.enrichIndexResults(baseId, indexResults, topK);
    } catch {
      return [];
    }
  }

  // info 关键词搜索：使用 BM25 排序（FTS5 不可用时的回退）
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

    // info 使用 BM25 计算关键词分数
    const contents = chunks.map((c) => c.content);
    const bm25 = new BM25(contents);
    const rawScores = bm25.score(query);
    // info BM25 返回多词元累加的未归一化和（量级随查询词数增长，可远超 1），
    // info 归一到 (0, 1] 与 FTS5 / LIKE 路径同量纲，保证阈值过滤强度一致
    const scores = normalizeBm25Scores(rawScores);

    const scored: SearchResultInternal[] = [];
    for (let i = 0; i < chunks.length; i++) {
      // info 命中判定沿用原始分（未命中为 0），归一后同为 0，二者等价
      if (rawScores[i] > 0) {
        scored.push({
          chunk: chunks[i],
          similarity: 0,
          keywordScore: scores[i],
          item: itemMap.get(chunks[i].itemId)!,
        });
      }
    }

    return scored.sort((a, b) => b.keywordScore - a.keywordScore).slice(0, topK);
  }

  // info 混合搜索：KnowledgeIndexStore hybrid 模式 + RRF 合并
  // info 融合分是 ranking 分数（RRF 排名倒数，量级 ≈0.01），与相似度阈值不同量纲，
  // info 因此混合检索不做阈值过滤，弱相关由 topK + rerank + MMR 控制
  private async hybridSearch(
    baseId: number,
    query: string,
    queryVector: number[],
    topK: number,
    _alpha: number,
  ): Promise<SearchResultInternal[]> {
    // info 尝试使用 KnowledgeIndexStore 的 hybrid 搜索
    try {
      const indexStore = knowledgeIndexStoreCache.get(String(baseId));
      const indexResults = indexStore.search({
        query,
        mode: 'hybrid',
        topK: topK * 2,
        queryVector: new Float32Array(queryVector),
        alpha: _alpha,
      });

      return (await this.enrichIndexResults(baseId, indexResults, topK)).slice(
        0,
        topK,
      );
    } catch {
      // info hybrid 索引不可用时，回退到分别搜索 + RRF 合并
      const [vectorResults, keywordResults] = await Promise.all([
        this.vectorSearch(baseId, queryVector, topK * 2),
        this.fts5Search(baseId, query, topK).then((r) =>
          r.length > 0 ? r : this.keywordSearch(baseId, query, topK),
        ),
      ]);

      const merged = rrfMerge(vectorResults, keywordResults).slice(0, topK);
      return merged.map((r) => ({
        chunk: r.chunk,
        item: r.item,
        similarity: 0,
        keywordScore: r.score,
      }));
    }
  }

  // info 主搜索入口（增强版：FTS5 + 向量索引 + Rerank + scoreKind）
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
    let searchMode = base.searchMode ?? 'hybrid';
    const alpha = base.hybridAlpha ?? 0.7;
    // info 内部搜索使用过取 topK，用于 rerank 后截断回原始 topK
    const internalTopK = Math.min(topK * OVERFETCH_FACTOR, CANDIDATE_CAP);

    // info 校验搜索模式与 queryVector 的匹配性
    if (searchMode === 'vector' || searchMode === 'hybrid') {
      if (!queryVector) {
        aiLogger.warn(`[KnowledgeSearchService] 搜索模式为 ${searchMode} 但无 queryVector，自动降级到 keyword 搜索`);
        searchMode = 'keyword';
      }
    }

    let results: SearchResultInternal[] = [];
    let scoreKind: KnowledgeSearchScoreKind = 'relevance';

    if (searchMode === 'hybrid' && queryVector) {
      results = await this.hybridSearch(
        knowledgeBaseId,
        query,
        queryVector,
        internalTopK,
        alpha,
      );
      scoreKind = 'ranking';
    } else if (searchMode === 'vector' && queryVector) {
      results = await this.vectorSearch(knowledgeBaseId, queryVector, internalTopK, threshold);
      scoreKind = 'relevance';
    } else {
      // info 默认使用 FTS5 搜索，回退到 BM25
      results = await this.fts5Search(knowledgeBaseId, query, internalTopK);
      if (results.length === 0) {
        results = await this.keywordSearch(knowledgeBaseId, query, internalTopK);
      }
      scoreKind = 'ranking';
    }

    // info 阈值过滤：只对 relevance 分数（向量余弦相似度）生效
    // info ranking 分数（BM25 / RRF 融合分）与相似度阈值量纲不同，按阈值过滤会误杀全部结果
    if (threshold > 0 && scoreKind === 'relevance') {
      results = results.filter((r) => r.similarity >= threshold);
    }

    // info Rerank 精排（可选）
    if (base.rerankModelId && results.length > 0) {
      const rerankInput = results.map((r, i) => ({
        content: r.chunk.content,
        index: i,
      }));
      const reranked = await knowledgeRerankService.rerank(
        query,
        rerankInput,
        base.rerankModelId,
      );
      // info 按 rerank 分数重新排序，截断回原始 topK
      const rerankedResults = reranked.results
        .sort((a, b) => b.score - a.score)
        .map((r) => results[r.index])
        .slice(0, topK);
      results = rerankedResults;
      // info 精排只改变排序不改变分数量纲，scoreKind 保持检索模式判定的结果
    }

    // info 可见性过滤：只返回 completed 状态且属于当前知识库的项
    const items = await AIKnowledgeStore.getItemsByBaseId(knowledgeBaseId);
    const itemMap = new Map<string, AIKnowledgeItem>();
    for (const item of items) {
      itemMap.set(item.id, item);
    }

    // info 过滤：排除缺失的、不属于当前知识库的、未完成的知识项
    const visibleResults = results.filter((r) => {
      const item = r.item || itemMap.get(r.chunk.itemId);
      if (!item) return false;
      if (item.baseId !== knowledgeBaseId) return false;
      if (item.status !== 'completed') return false;
      return true;
    });

    // info MMR 多样性重排：单维相关性排序易被同文档相邻分块占满 topK，
    // info 此处仅重排可见结果并截断到 topK，不改分值语义（scoreKind 保持原判定）
    const diversified = mmrRerank(
      visibleResults.map((r) => ({
        result: r,
        content: r.chunk.content,
        score: r.similarity || r.keywordScore,
      })),
      topK,
    ).map((entry) => entry.result);

    return diversified.map((r, index) => {
      const item = r.item || itemMap.get(r.chunk.itemId);
      return {
        chunkId: r.chunk.id,
        content: r.chunk.content,
        score: r.similarity || r.keywordScore,
        scoreKind,
        rank: index + 1,
        itemName: item?.name ?? 'unknown',
        itemPath: item?.path ?? 'unknown',
        knowledgeBaseName: base.name,
        baseId: knowledgeBaseId,
        itemId: item?.id ?? r.chunk.itemId ?? '',
      };
    });
  }

  // info 读取概念（知识项）的完整内容，按 relative_path 定位
  public async readConcept(
    baseId: number,
    conceptId: string,
    offset = 0,
    limit = 500,
  ): Promise<{ content: string; totalLines: number; offset: number; limit: number }> {
    const indexStore = knowledgeIndexStoreCache.get(String(baseId));
    try {
      const material = indexStore.getMaterialByRelativePath(conceptId);
      if (!material) {
        return { content: '', totalLines: 0, offset: 0, limit: 0 };
      }

      const fullContent = indexStore.readMaterialContent(material.material_id);
      const lines = fullContent.split(/\r?\n/);
      const totalLines = lines.length;

      const start = Math.min(offset, totalLines);
      const end = Math.min(start + limit, totalLines);
      let content = lines.slice(start, end).join('\n');

      // info 单页最多 20000 字符
      if (content.length > 20000) {
        content = content.substring(0, 20000);
      }

      return {
        content,
        totalLines,
        offset: start,
        limit: end - start,
      };
    } finally {
      // info 无需手动关闭，由 KnowledgeIndexStoreCache 统一管理生命周期
    }
  }

  // info 在知识库中按正则搜索概念内容
  public async grepConcept(
    baseId: number,
    pattern: string,
  ): Promise<{ matches: Array<{ line: string; lineNumber: number; content: string }> }> {
    const indexStore = knowledgeIndexStoreCache.get(String(baseId));
    try {
      // info 获取所有材料的 relative_path
      const materials = indexStore.getAllMaterials();
      const allMatches: Array<{ line: string; lineNumber: number; content: string }> = [];

      for (const material of materials) {
        const matches = indexStore.grepMaterialContent(material.material_id, pattern);
        for (const m of matches) {
          allMatches.push(m);
          if (allMatches.length >= 200) break;
        }
        if (allMatches.length >= 200) break;
      }

      return { matches: allMatches };
    } finally {
      // info 无需手动关闭，由 KnowledgeIndexStoreCache 统一管理生命周期
    }
  }
}

export const KnowledgeSearchService = new KnowledgeSearchServiceClass();