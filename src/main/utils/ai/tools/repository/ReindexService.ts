// info 重新索引服务：文件 → 分块 → 向量化 → 存储（含向量索引 + FTS5 全文索引）
import * as fs from 'fs';
import * as path from 'path';
import { AIKnowledgeStore } from '../../../nodeServer/store/ai/knowledge';
import type { AIKnowledgeModel } from '../../../nodeServer/types/ai/knowledgeType';
import { chunkText } from './TextChunker';
import { EmbeddingService } from './EmbeddingService';
import { knowledgeIndexStoreCache } from './KnowledgeIndexStoreCache';
import { type KnowledgeIndexRebuildMaterialInput } from './KnowledgeIndexStore';
import { refineLocalEmbeddingChunks } from './localEmbeddingTokenLimit';
import { LOCAL_EMBEDDING_UNIQUE_MODEL_ID } from '../../../../../shared/localEmbeddingConstants';
import { aiLogger } from '../../../logger';
import { KnowledgeLockManager } from '../../../aiRuntime/core/KnowledgeLockManager';
import { resolveItemFilePath } from './KnowledgePathStorage';

// info 锁管理器实例
const knowledgeLockManager = KnowledgeLockManager.getInstance();
import { fileProcessingService } from './FileProcessingService';

// info 重新索引单个知识项（文件）- 内部实现，不获取锁
// info 流程：读取文件 → 文本分块 → 生成嵌入向量 → 存储分块 → 同步向量索引
// info onProgress: 可选进度回调，参数为 (progress: 0-100, message: string)
async function reindexItemInternal(
  base: AIKnowledgeModel,
  itemId: string,
  filePath: string,
  onProgress?: (progress: number, message: string) => void,
): Promise<void> {
  // info 通过缓存获取向量索引存储实例（每个知识库独立 index.sqlite）
  const baseIdStr = String(base.id);
  const indexStore = knowledgeIndexStoreCache.get(baseIdStr);

  try {
    // info 步骤0：更新状态为 preparing（开始准备索引）
    await AIKnowledgeStore.updateItem(itemId, {
      status: 'preparing',
      error: undefined,
    });
    onProgress?.(10, '准备中...');

    // info 读取文件内容
    if (!fs.existsSync(filePath)) {
      throw new Error(`文件不存在: ${filePath}`);
    }

    // info 非 .md / .txt 文件通过 FileProcessingService 处理（PDF/DOCX/XLSX 等）
    const ext = path.extname(filePath).toLowerCase();
    let content: string;
    if (ext !== '.md' && ext !== '.txt') {
      const result = await fileProcessingService.processFile(filePath);
      if (!result.success) {
        aiLogger.warn(
          `[ReindexService] 文件 ${filePath} 处理失败: ${result.error}，将使用空文本继续`,
        );
      }
      content = result.text || '';
    } else {
      content = fs.readFileSync(filePath, 'utf-8');
    }

    if (!content.trim()) {
      // info 空文件，清理旧分块和索引后标记为完成
      const oldChunks = await AIKnowledgeStore.getChunksByItemId(itemId);
      await indexStore.deleteByChunkIds(oldChunks.map((c) => c.id));
      await AIKnowledgeStore.deleteChunksByItemId(itemId);
      await AIKnowledgeStore.updateItem(itemId, {
        status: 'completed',
        chunkCount: 0,
        error: undefined,
      });
      return;
    }

    // info 步骤0.5：更新状态为 processing（开始处理文件）
    await AIKnowledgeStore.updateItem(itemId, { status: 'processing' });

    // info 步骤1：更新状态为 reading
    await AIKnowledgeStore.updateItem(itemId, { status: 'reading' });
    onProgress?.(20, '读取文件中...');

    // info 步骤2：文本分块（使用知识库配置的分块策略）
    const chunks = chunkText(
      content,
      base.chunkSize,
      base.chunkOverlap,
      base.chunkStrategy || 'structured',
      base.chunkSeparator || '\n\n',
    );

    if (chunks.length === 0) {
      const oldChunks = await AIKnowledgeStore.getChunksByItemId(itemId);
      await indexStore.deleteByChunkIds(oldChunks.map((c) => c.id));
      await AIKnowledgeStore.deleteChunksByItemId(itemId);
      await AIKnowledgeStore.updateItem(itemId, {
        status: 'completed',
        chunkCount: 0,
        error: undefined,
      });
      return;
    }

    // info 步骤2.5：本地 Embedding Token 限制精炼
    // info 使用本地模型时，通过 Worker tokenizer 精炼 chunk 使其不超 token 上限
    const isLocalEmbedding =
      base.embeddingModelId === LOCAL_EMBEDDING_UNIQUE_MODEL_ID;
    const finalChunks = isLocalEmbedding
      ? await refineLocalEmbeddingChunks(base, content, chunks)
      : chunks;

    // info 步骤3：更新状态为 embedding
    await AIKnowledgeStore.updateItem(itemId, {
      status: 'embedding',
      chunkCount: finalChunks.length,
    });
    onProgress?.(50, '生成向量嵌入中...');

    // info 步骤4：生成嵌入向量（如果配置了 embedding 模型）
    const hasEmbedding = Boolean(base.embeddingModelId);

    // info 步骤5：清理旧分块和旧向量索引
    const oldChunks = await AIKnowledgeStore.getChunksByItemId(itemId);
    if (oldChunks.length > 0) {
      await indexStore.deleteByChunkIds(oldChunks.map((c) => c.id));
    }
    await AIKnowledgeStore.deleteChunksByItemId(itemId);

    // info 批量生成嵌入向量
    const embeddings: number[][] = [];

    if (hasEmbedding) {
      try {
        // info 按 token 预算分批 + 有界并发，合并单条请求以降低往返次数与超时概率
        const generated = await EmbeddingService.generateEmbeddings(
          base.embeddingModelId!,
          finalChunks.map((chunk) => chunk.content),
        );
        for (const vector of generated) {
          embeddings.push(vector ?? []);
        }
      } catch (embedErr) {
        aiLogger.warn(`[ReindexService] 嵌入生成部分失败: ${String(embedErr)}`);
        // info 嵌入失败不阻塞分块存储，向量字段为空
      }
    }

    // info 步骤6：存储分块到主数据库
    const chunkRecords = finalChunks.map((chunk, index) => ({
      itemId,
      content: chunk.content,
      tokenCount: chunk.estimatedTokens,
      chunkIndex: chunk.chunkIndex,
      metadata: JSON.stringify({
        source: filePath,
        itemId,
        itemType: 'file',
        chunkIndex: chunk.chunkIndex,
        tokenCount: chunk.estimatedTokens,
      }),
      vector:
        embeddings[index] && embeddings[index].length > 0
          ? Buffer.from(new Float32Array(embeddings[index]).buffer)
          : undefined,
    }));

    onProgress?.(70, '写入索引中...');

    const createdChunks = await AIKnowledgeStore.createChunks(chunkRecords);

    // info 步骤6.5：同步到 FTS5 全文索引 + 向量索引（KnowledgeIndexStore）
    // info 使用 rebuildMaterial 原子替换材料的所有索引数据
    // info 包括：content（去重文本）、search_unit（分块映射）、search_text（FTS 文本）、
    // info        embedding（去重向量）、search_text_fts（FTS5 trigram 虚拟表）
    const materialInput: KnowledgeIndexRebuildMaterialInput[] = [];
    for (let i = 0; i < createdChunks.length; i++) {
      const hasVec = embeddings[i] && embeddings[i].length > 0;
      materialInput.push({
        chunkId: createdChunks[i].id,
        content: createdChunks[i].content,
        embedding: hasVec ? new Float32Array(embeddings[i]) : undefined,
      });
    }
    indexStore.rebuildMaterial(itemId, filePath, materialInput);

    // info 步骤7：更新知识项状态为完成
    await AIKnowledgeStore.updateItem(itemId, {
      status: 'completed',
      chunkCount: finalChunks.length,
      error: undefined,
    });
    onProgress?.(100, '索引完成');
  } catch (error) {
    const errMsg = `重新索引失败: ${String(error)}`;
    aiLogger.error(`[ReindexService] ${errMsg}`);

    await AIKnowledgeStore.updateItem(itemId, {
      status: 'failed',
      error: errMsg,
    });

    // info 向上抛出，交由 JobManager 将任务置为失败并把错误暴露给前端，禁止静默吞掉
    throw error;
  } finally {
    // info 无需手动关闭，由 KnowledgeIndexStoreCache 统一管理生命周期
  }
}

// info 重新索引单个知识项（文件）- 公共 API，自动获取知识库锁
// info 流程：获取锁 → 委托内部实现 → 释放锁
export async function reindexItem(
  base: AIKnowledgeModel,
  itemId: string,
  filePath: string,
  onProgress?: (progress: number, message: string) => void,
): Promise<void> {
  await knowledgeLockManager.runExclusive(base.id, () =>
    reindexItemInternal(base, itemId, filePath, onProgress),
  );
}

// info 重新索引知识库下的所有知识项（含锁保护）
// info 返回 { total, successCount, failedCount } 供上层汇总展示
export async function reindexBase(
  baseId: number,
  onProgress?: (progress: number, message: string) => void,
): Promise<{ total: number; successCount: number; failedCount: number }> {
  return await knowledgeLockManager.runExclusive(baseId, async () => {
    const base = await AIKnowledgeStore.getKnowledgeDetail(baseId);
    if (!base) {
      throw new Error('知识库不存在');
    }

    // info 并行处理知识项，最大并发 3
    const MAX_CONCURRENCY = 3;
    const items = await AIKnowledgeStore.getItemsByBaseId(baseId);
    const activeItems = items.filter((item) => item.status !== 'deleting');
    let itemIndex = 0;
    let successCount = 0;
    let failedCount = 0;

    // info 并发池：同时处理最多 MAX_CONCURRENCY 个知识项
    const workers = Array.from(
      { length: Math.min(MAX_CONCURRENCY, activeItems.length) },
      async () => {
        let hasMore = true;
        while (hasMore) {
          const index = itemIndex++;
          if (index >= activeItems.length) {
            hasMore = false;
            break;
          }
          const item = activeItems[index];

          // info 统一解析源文件路径；解析失败时标记该项失败并跳过
          let fullPath: string;
          try {
            fullPath = resolveItemFilePath(base, item).fullPath;
          } catch (pathErr) {
            failedCount++;
            aiLogger.error(
              `[ReindexService] 源文件解析失败: itemId=${item.id}, error=${String(pathErr)}`,
            );
            await AIKnowledgeStore.updateItem(item.id, {
              status: 'failed',
              error: String(pathErr),
            });
            continue;
          }

          try {
            await reindexItemInternal(
              base,
              item.id,
              fullPath,
              (subProgress, subMessage) => {
                const mappedProgress = Math.round(
                  ((index + subProgress / 100) / activeItems.length) * 100,
                );
                onProgress?.(
                  mappedProgress,
                  `${subMessage} (${index + 1}/${activeItems.length})`,
                );
              },
            );
            successCount++;
          } catch (err) {
            failedCount++;
            aiLogger.error(
              `[ReindexService] 索引失败: itemId=${item.id}, error=${String(err)}`,
            );
          }
        }
      },
    );
    await Promise.all(workers);

    onProgress?.(100, '全量索引完成');
    return { total: activeItems.length, successCount, failedCount };
  });
}
