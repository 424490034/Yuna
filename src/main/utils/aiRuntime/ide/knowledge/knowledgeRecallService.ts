/**
 * knowledgeRecallService — 知识库挂载地图与自动召回编排服务
 *
 * 职责：
 * 1) 由持久挂载构建有界挂载库地图（system project 段；不含临时 @ 库）；
 * 2) 本轮直接用户提问首步按有效挂载自动召回片段（并发≤4、单库隔离、fail-open）；
 * 3) 生成会话绑定句柄并格式化有界摘要文本。
 */
import { aiLogger } from '../../../logger';
import { AIKnowledgeStore } from '../../../nodeServer/store/ai/knowledge';
import type { KnowledgeSearchOutputItem } from '../../../ai/tools/repository/KnowledgeSearchService';
import { KnowledgeSearchService } from '../../../ai/tools/repository/KnowledgeSearchService';
import { EmbeddingService } from '../../../ai/tools/repository/EmbeddingService';
import { getKnowledgeHandleCodec } from './knowledgeHandleCodec';
import { resolveEffectiveMounts } from './knowledgeMountService';
import { selectRecallMounts, type EffectiveKnowledgeMount } from './knowledgeMountCore';
import {
  formatAutomaticRecall,
  formatMountCatalog,
} from './knowledgeRecallFormatCore';
import {
  KNOWLEDGE_CATALOG_MAX_CHARS,
  KNOWLEDGE_QUERY_MAX_CHARS,
  shouldAutoRecall,
  type AutoRecallCandidate,
  type AutoRecallHit,
  type KnowledgeCatalogMount,
} from './knowledgeRecallSettingsCore';
import { selectAutoRecallHits } from './knowledgeRecallCore';
import { evaluateRecallLexicalGate } from './knowledgeRecallGateCore';
import { readKnowledgeRecallSettings } from './knowledgeSettingsReader';

// info 自动召回并发上限
const AUTO_RECALL_CONCURRENCY = 4;
// info 自动召回过取倍数与上限
const AUTO_RECALL_OVERFETCH_FACTOR = 3;
const AUTO_RECALL_MAX_FETCH = 20;

// info 自动召回候选（附带格式化所需的来源上下文）
interface RecallCandidateWithContext extends AutoRecallCandidate {
  /** 知识库名称 */
  baseName: string;
  /** 知识项名称 */
  itemName: string;
  /** 知识项相对路径 */
  itemPath: string;
  /** 片段正文 */
  snippet: string;
}

/**
 * 构建挂载库地图文本（system project 段）
 * @param params 线程与工作区
 * @returns 有界地图文本；无挂载或异常返回空串
 */
export async function buildKnowledgeMountCatalogForTurn(params: {
  threadId: string;
  workspaceRoot?: string;
}): Promise<string> {
  try {
    // info 读取召回设置（地图预算与 recallMaxChars 取小）
    const settings = readKnowledgeRecallSettings();
    // info 解析有效挂载（仅持久挂载，不含本轮显式 @ 临时项）
    const effective = await resolveEffectiveMounts({
      threadId: params.threadId,
      workspaceRoot: params.workspaceRoot,
    });
    const mounts: KnowledgeCatalogMount[] = selectRecallMounts(effective)
      .filter((mount) => mount.source !== 'explicit')
      .map((mount) => ({
        knowledgeBaseId: mount.knowledgeBaseId,
        name: mount.name,
        description: mount.description,
      }));
    return formatMountCatalog(
      mounts,
      Math.min(settings.recallMaxChars, KNOWLEDGE_CATALOG_MAX_CHARS),
    );
  } catch (error) {
    aiLogger.warn(`[knowledge-recall] 挂载库地图构建失败（降级为空）: ${String(error)}`);
    return '';
  }
}

// info 有界并发执行（保持输入顺序）
async function mapBoundedConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  // info 结果按原下标写入，保证输出顺序稳定
  const results = new Array<R>(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(Math.max(1, limit), items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index] as T);
    }
  });
  await Promise.all(runners);
  return results;
}

// info 单个挂载库的检索（异常时返回空数组，不向外抛出）
async function searchOneMount(
  mount: EffectiveKnowledgeMount,
  query: string,
  perMountTopK: number,
): Promise<RecallCandidateWithContext[]> {
  try {
    // info 读取知识库详情以获取检索/嵌入配置
    const base = await AIKnowledgeStore.getKnowledgeDetail(mount.knowledgeBaseId);
    if (!base) {
      return [];
    }
    // info 混合/向量模式按需生成查询向量
    let queryVector: number[] | undefined;
    const supportsVector = base.searchMode === 'hybrid' || base.searchMode === 'vector';
    if (supportsVector && base.embeddingModelId) {
      queryVector =
        (await EmbeddingService.generateEmbedding(base.embeddingModelId, query)) ?? undefined;
    }
    // info 复用既有知识库检索服务
    const results: KnowledgeSearchOutputItem[] = await KnowledgeSearchService.search({
      query,
      knowledgeBaseId: mount.knowledgeBaseId,
      queryVector,
      topK: perMountTopK,
    });
    return results.map((item) => ({
      baseId: item.baseId,
      itemId: item.itemId,
      chunkId: item.chunkId,
      score: item.score,
      scoreKind: item.scoreKind,
      baseName: mount.name,
      itemName: item.itemName,
      itemPath: item.itemPath,
      snippet: item.content,
    }));
  } catch (error) {
    aiLogger.warn(
      `[knowledge-recall] 自动召回单库检索失败（忽略该库）: baseId=${mount.knowledgeBaseId}, error=${String(error)}`,
    );
    return [];
  }
}

/**
 * 计算本轮自动召回摘要块
 * @param params 线程、工作区、显式 @ 选库与用户原始输入
 * @returns 有界召回文本；未触发/无命中/异常返回空串
 */
export async function buildAutoRecallForTurn(params: {
  threadId: string;
  workspaceRoot?: string;
  explicitBaseIds?: readonly number[];
  rawUserText: string;
}): Promise<string> {
  try {
    // info 读取召回设置；0 条关闭自动召回
    const settings = readKnowledgeRecallSettings();
    if (settings.autoRecallLimit === 0) {
      return '';
    }
    // info 查询门槛：空/过短/问候跳过；截断超长文本
    const query = (params.rawUserText ?? '').trim().slice(0, KNOWLEDGE_QUERY_MAX_CHARS);
    if (!shouldAutoRecall(query)) {
      return '';
    }
    // info 解析有效挂载（含本轮显式 @ 临时库）
    const effective = await resolveEffectiveMounts({
      threadId: params.threadId,
      workspaceRoot: params.workspaceRoot,
      explicitBaseIds: params.explicitBaseIds,
    });
    const mounts = selectRecallMounts(effective);
    if (mounts.length === 0) {
      return '';
    }
    // info 每库取 limit*3 条候选（上限 20）
    const perMountTopK = Math.min(
      settings.autoRecallLimit * AUTO_RECALL_OVERFETCH_FACTOR,
      AUTO_RECALL_MAX_FETCH,
    );
    // info 并发检索（≤4），单库异常隔离
    const batches = await mapBoundedConcurrency(mounts, AUTO_RECALL_CONCURRENCY, (mount) =>
      searchOneMount(mount, query, perMountTopK),
    );
    const allCandidates = batches.flat();
    // info 排序类命中先过词面覆盖闸门：避免关键词/FTS 仅命中虚词时注入无关片段
    const gatedCandidates = allCandidates.filter(
      (candidate) =>
        candidate.scoreKind === 'relevance' ||
        evaluateRecallLexicalGate(
          query,
          `${candidate.itemName}\n${candidate.itemPath}\n${candidate.snippet}`,
        ).pass,
    );
    // info 阈值/去重/排序/条数筛选
    const selected = selectAutoRecallHits(
      gatedCandidates,
      settings.autoRecallLimit,
      settings.autoRecallMinScore,
    );
    if (selected.length === 0) {
      return '';
    }
    // info 为每个命中签会话绑定句柄
    const codec = getKnowledgeHandleCodec();
    const hits: AutoRecallHit[] = selected.map(({ hit, normalizedScore }) => ({
      baseId: hit.baseId,
      baseName: hit.baseName,
      itemId: hit.itemId,
      itemName: hit.itemName,
      itemPath: hit.itemPath,
      chunkId: hit.chunkId,
      normalizedScore,
      handle: codec.sign(params.threadId, hit.baseId, hit.itemId),
      snippet: hit.snippet,
    }));
    // info 按字符预算格式化
    return formatAutomaticRecall(hits, settings.recallMaxChars);
  } catch (error) {
    aiLogger.warn(`[knowledge-recall] 自动召回失败（fail-open）: ${String(error)}`);
    return '';
  }
}
