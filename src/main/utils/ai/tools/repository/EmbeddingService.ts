// info 嵌入服务：文本 → 向量，供知识库语义检索与索引共用
import { aiLogger } from '../../../logger';
import {
  isAbortError,
  planEmbeddingBatches,
  runWithConcurrency,
  runWithRetry,
  type EmbeddingBatchOptions,
  type RetryPolicy,
} from './embeddingBatch';
import {
  embeddingQueryCache,
  makeEmbeddingCacheKey,
} from './embeddingQueryCache';
import {
  isEmbeddingModelV3,
  resolveCaller,
  toNumberVector,
  type EmbeddingCaller,
} from './embeddingCaller';

// info 批量嵌入的执行选项
interface EmbeddingRunOptions extends Partial<EmbeddingBatchOptions> {
  concurrency?: number;
  // info 单批失败重试策略（指数退避 + 抖动 + 上限）
  retry?: Partial<RetryPolicy>;
  // info 外部取消信号，取消后不再发起新批次并尽快退出
  signal?: AbortSignal;
  // info 单次嵌入请求超时时间（毫秒），0 表示不限
  timeoutMs?: number;
}

// info 单条查询向量生成选项
export interface GenerateEmbeddingOptions {
  // info 索引版本参与缓存键，索引变化后缓存自动失效
  indexVersion?: number;
  signal?: AbortSignal;
  timeoutMs?: number;
  retry?: Partial<RetryPolicy>;
}

// info 查询向量单次请求默认超时：慢请求及时退出，避免搜索长时间挂起
const QUERY_EMBEDDING_TIMEOUT_MS = 60_000;

// info 索引批量单次请求默认超时：为本地模型首次加载留出余量
const INDEX_EMBEDDING_TIMEOUT_MS = 180_000;

// info 本地模型的批次默认值：输入已被 token 精炼，控制单批总量避免 Worker 内存峰值
const LOCAL_BATCH_DEFAULTS: Required<EmbeddingBatchOptions> & { concurrency: number } = {
  maxBatchTokens: 2048,
  maxBatchItems: 8,
  concurrency: 1,
};

// info 远程模型的批次默认值：合并更多文本以降低请求数
const REMOTE_BATCH_DEFAULTS: Required<EmbeddingBatchOptions> & { concurrency: number } = {
  maxBatchTokens: 4096,
  maxBatchItems: 16,
  concurrency: 3,
};

// info 对单批文本执行一次嵌入请求，返回与输入数量一致的向量数组
async function doEmbedBatch(
  caller: EmbeddingCaller,
  texts: string[],
): Promise<Array<number[] | null>> {
  if (caller.kind === 'local') {
    const { embedTexts } = await import('../../../aiRuntime/inference/localEmbeddingProvider');
    const vectors = await embedTexts(texts);
    return texts.map((_, index) => (vectors[index] ? toNumberVector(vectors[index]) : null));
  }

  // info V2/V3 均支持 values 数组批量请求，按类型守卫收窄避免联合签名冲突
  const result: { embeddings: Array<number[] | Float32Array> } = isEmbeddingModelV3(caller.model)
    ? await caller.model.doEmbed({ values: texts })
    : await caller.model.doEmbed({ values: texts });

  if (!result.embeddings || result.embeddings.length === 0) {
    aiLogger.warn('[EmbeddingService] doEmbed 返回空结果');
    return texts.map(() => null);
  }

  return texts.map((_, index) => {
    const vector = result.embeddings[index];
    return vector ? toNumberVector(vector) : null;
  });
}

// info 嵌入服务类
class EmbeddingServiceClass {
  // info 生成单个文本的嵌入向量
  // info 走查询向量缓存：相同「模型 + 索引版本 + 文本」只请求一次，供多个知识库共享
  async generateEmbedding(
    embeddingModelId: string,
    text: string,
    options?: GenerateEmbeddingOptions,
  ): Promise<number[] | null> {
    // info 命中缓存直接返回副本，避免调用方污染缓存内容
    const indexVersion = options?.indexVersion ?? 0;
    const cacheKey = makeEmbeddingCacheKey(embeddingModelId, text, indexVersion);
    const cached = embeddingQueryCache.get(cacheKey);
    if (cached) {
      return cached.slice();
    }

    // info 未命中则走批量入口（单批单条），失败不写缓存以便下次重试
    const [vector] = await this.generateEmbeddings(embeddingModelId, [text], {
      signal: options?.signal,
      timeoutMs: options?.timeoutMs ?? QUERY_EMBEDDING_TIMEOUT_MS,
      retry: options?.retry,
    });
    if (!vector) {
      return null;
    }

    embeddingQueryCache.set(cacheKey, vector);
    return vector.slice();
  }

  // info 批量生成嵌入向量：按 token 预算分批 + 有界并发，返回与输入数量一致的结果
  async generateEmbeddings(
    embeddingModelId: string,
    texts: string[],
    options?: EmbeddingRunOptions,
  ): Promise<Array<number[] | null>> {
    if (texts.length === 0) {
      return [];
    }

    // info 解析 modelRef 获取 providerKey / modelId
    const sepIndex = embeddingModelId.indexOf('/');
    if (sepIndex <= 0 || sepIndex >= embeddingModelId.length - 1) {
      aiLogger.warn(`[EmbeddingService] 无效的 embeddingModelId 格式: "${embeddingModelId}"`);
      return texts.map(() => null);
    }

    const caller = await resolveCaller(
      embeddingModelId.slice(0, sepIndex),
      embeddingModelId.slice(sepIndex + 1),
    );
    if (!caller) {
      return texts.map(() => null);
    }

    // info 合并调用方默认值与显式覆盖项
    const defaults = caller.kind === 'local' ? LOCAL_BATCH_DEFAULTS : REMOTE_BATCH_DEFAULTS;
    const batchOptions: EmbeddingBatchOptions = {
      maxBatchTokens: options?.maxBatchTokens ?? defaults.maxBatchTokens,
      maxBatchItems: options?.maxBatchItems ?? defaults.maxBatchItems,
    };
    const concurrency = options?.concurrency ?? defaults.concurrency;

    // info 预分配结果数组，保证顺序与输入一致
    const results: Array<number[] | null> = new Array(texts.length).fill(null);

    try {
      // info 外部已取消时直接返回空结果，避免发起新请求
      if (options?.signal?.aborted) {
        return results;
      }

      // info 按预算切批后并发处理，单批失败仅影响该批
      const batches = planEmbeddingBatches(texts, batchOptions);
      await runWithConcurrency(batches, concurrency, async (indices) => {
        // info 取消后不再领取新批次
        if (options?.signal?.aborted) {
          return;
        }
        try {
          // info 单批失败按指数退避重试，耗尽后仅该批置空，不触发整体重建
          const vectors = await runWithRetry(
            async () =>
              doEmbedBatch(
                caller,
                indices.map((index) => texts[index]),
              ),
            {
              policy: options?.retry,
              signal: options?.signal,
              timeoutMs: options?.timeoutMs ?? INDEX_EMBEDDING_TIMEOUT_MS,
            },
          );
          for (let offset = 0; offset < indices.length; offset++) {
            results[indices[offset]] = vectors[offset] ?? null;
          }
        } catch (error) {
          // info 取消/超时视为可退出状态，保留空向量交给上层降级
          if (isAbortError(error) || options?.signal?.aborted) {
            aiLogger.info('[EmbeddingService] 批量嵌入已取消');
            return;
          }
          aiLogger.warn(`[EmbeddingService] 批量嵌入失败: ${String(error)}`);
        }
      });
    } catch (error) {
      aiLogger.error(`[EmbeddingService] 生成嵌入向量失败: ${String(error)}`);
    }

    return results;
  }
}

// info 导出单例
export const EmbeddingService = new EmbeddingServiceClass();
