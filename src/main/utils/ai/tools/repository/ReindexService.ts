// info 重新索引服务：文件 → 分块 → 向量化 → 存储
import * as fs from 'fs';
import { AIKnowledgeStore } from '../../../nodeServer/store/ai/knowledge';
import type { AIKnowledgeModel } from '../../../nodeServer/types/ai/knowledgeType';
import { chunkText } from './TextChunker';
import { EmbeddingService } from './EmbeddingService';
import { refineLocalEmbeddingChunks } from './localEmbeddingTokenLimit';
import { LOCAL_EMBEDDING_UNIQUE_MODEL_ID } from '../../../../../shared/localEmbeddingConstants';
import { aiLogger } from '../../../logger';

// info 重新索引单个知识项（文件）
// info 流程：读取文件 → 文本分块 → 生成嵌入向量 → 存储分块
export async function reindexItem(
  base: AIKnowledgeModel,
  itemId: string,
  filePath: string,
): Promise<void> {
  try {
    // info 读取文件内容
    if (!fs.existsSync(filePath)) {
      throw new Error(`文件不存在: ${filePath}`);
    }

    const content = fs.readFileSync(filePath, 'utf-8');

    if (!content.trim()) {
      // info 空文件，直接标记为完成
      await AIKnowledgeStore.deleteChunksByItemId(itemId);
      await AIKnowledgeStore.updateItem(itemId, {
        status: 'completed',
        chunkCount: 0,
        error: undefined,
      });
      return;
    }

    // info 步骤1：更新状态为 reading
    await AIKnowledgeStore.updateItem(itemId, { status: 'reading' });

    // info 步骤2：文本分块
    const chunks = chunkText(content, base.chunkSize, base.chunkOverlap);

    if (chunks.length === 0) {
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

    // info 步骤4：生成嵌入向量（如果配置了 embedding 模型）
    const hasEmbedding = Boolean(base.embeddingModelId);

    // info 步骤5：删除旧分块，创建新分块
    await AIKnowledgeStore.deleteChunksByItemId(itemId);

    // info 批量生成嵌入向量
    const embeddings: number[][] = [];

    if (hasEmbedding) {
      try {
        // info 逐块生成嵌入（避免单次请求过大）
        for (const chunk of finalChunks) {
          const embedding = await EmbeddingService.generateEmbedding(
            base.embeddingModelId!,
            chunk.content,
          );
          embeddings.push(embedding ?? []);
        }
      } catch (embedErr) {
        aiLogger.warn(`[ReindexService] 嵌入生成部分失败: ${String(embedErr)}`);
        // info 嵌入失败不阻塞分块存储，向量字段为空
      }
    }

    // info 步骤6：存储分块
    const chunkRecords = finalChunks.map((chunk, index) => ({
      itemId,
      content: chunk.content,
      tokenCount: chunk.tokenCount,
      chunkIndex: chunk.chunkIndex,
      metadata: JSON.stringify({
        source: filePath,
        itemId,
        itemType: 'file',
        chunkIndex: chunk.chunkIndex,
        tokenCount: chunk.tokenCount,
      }),
      vector:
        embeddings[index] && embeddings[index].length > 0
          ? Buffer.from(new Float32Array(embeddings[index]).buffer)
          : undefined,
    }));

    await AIKnowledgeStore.createChunks(chunkRecords);

    // info 步骤7：更新知识项状态为完成
    await AIKnowledgeStore.updateItem(itemId, {
      status: 'completed',
      chunkCount: finalChunks.length,
      error: undefined,
    });
  } catch (error) {
    const errMsg = `重新索引失败: ${String(error)}`;
    aiLogger.error(`[ReindexService] ${errMsg}`);

    await AIKnowledgeStore.updateItem(itemId, {
      status: 'failed',
      error: errMsg,
    });
  }
}

// info 重新索引知识库下的所有知识项
export async function reindexBase(baseId: number): Promise<void> {
  const base = await AIKnowledgeStore.getKnowledgeDetail(baseId);
  if (!base) {
    throw new Error('知识库不存在');
  }

  const items = await AIKnowledgeStore.getItemsByBaseId(baseId);

  for (const item of items) {
    const fullPath = item.path;
    await reindexItem(base, item.id, fullPath);
  }
}
