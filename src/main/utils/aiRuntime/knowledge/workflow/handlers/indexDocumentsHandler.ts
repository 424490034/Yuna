// info 索引文档处理器
// info 核心索引流程：读取文档 -> 分块 -> 嵌入 -> 写入索引

import { WorkflowJobType, type WorkflowJobHandler } from '../types';
import { registerHandlerFactory } from './types';

function createIndexDocumentsHandler(): WorkflowJobHandler {
  return {
    type: WorkflowJobType.INDEX_DOCUMENTS,
    defaultConcurrency: 5,
    timeoutMs: 30 * 60 * 1000, // 30 分钟
    maxRetries: 3,
    retryBaseDelayMs: 1000,

    async execute(job, context) {
      const { baseId, itemId } = job;

      context.log('info', `Starting index-documents for item ${itemId} in base ${baseId}`);

      // info 步骤 1：加载项，跳过已删除/已完成/不存在的项
      context.reportProgress(5, 'reading');
      const item = await loadIndexDocumentItem(itemId);
      if (!item || item.status === 'deleting' || item.status === 'completed') {
        context.log('info', `Item ${itemId} skipped (status: ${item?.status})`);
        return { status: 'completed', detail: { skipped: true, reason: 'item_state' } };
      }

      // info 步骤 2：确保快照（url 从网络获取，note 使用已有内容）
      context.reportProgress(15, 'reading');
      const snapshot = await ensureSnapshot(itemId, item.type, item.data);
      if (!snapshot) {
        return { status: 'failed', error: 'Failed to create snapshot' };
      }

      // info 步骤 3：读取文档内容
      context.reportProgress(30, 'reading');
      const documents = await readItemDocuments(item);
      if (documents.length === 0) {
        return { status: 'failed', error: 'No content to index' };
      }

      // info 步骤 4：分块
      context.reportProgress(50, 'reading');
      const chunks = await chunkDocuments(documents, item.config);
      if (chunks.length === 0) {
        return { status: 'failed', error: 'Chunking produced no chunks' };
      }

      // info 步骤 5：构建嵌入输入
      context.reportProgress(70, 'embedding');
      const material = await buildEmbeddingInput(itemId, chunks);

      // info 步骤 6：在锁内写入索引
      context.reportProgress(85, 'writing');
      const release = await context.acquireLock(baseId);
      try {
        await writeItemMaterial(baseId, itemId, material);
        await updateItemStatus(itemId, 'completed');
        context.reportProgress(100, 'done');
        return {
          status: 'completed',
          detail: { chunksCount: chunks.length, documentCount: documents.length },
        };
      } finally {
        release();
      }
    },
  };
}

// info 模拟相关函数
async function loadIndexDocumentItem(_itemId: string): Promise<{
  type: string;
  status: string;
  data: Record<string, unknown>;
  config: { chunkSize: number; chunkOverlap: number };
} | null> {
  return {
    type: 'file',
    status: 'processing',
    data: { source: 'document.txt' },
    config: { chunkSize: 1024, chunkOverlap: 200 },
  };
}

async function ensureSnapshot(
  _itemId: string,
  _type: string,
  _data: Record<string, unknown>,
): Promise<boolean> {
  return true;
}

interface DocumentContent {
  text: string;
  metadata: Record<string, unknown>;
}

interface DocumentChunk {
  text: string;
  index: number;
  metadata: Record<string, unknown>;
}

async function readItemDocuments(_item: {
  type: string;
  data: Record<string, unknown>;
}): Promise<DocumentContent[]> {
  return [{ text: 'Sample document content', metadata: { source: 'test' } }];
}

async function chunkDocuments(
  documents: DocumentContent[],
  config: { chunkSize: number; chunkOverlap: number },
): Promise<DocumentChunk[]> {
  const chunks: DocumentChunk[] = [];
  for (const doc of documents) {
    // info 简单分块逻辑
    const text = doc.text;
    const chunkSize = config.chunkSize;
    for (let i = 0; i < text.length; i += chunkSize) {
      chunks.push({
        text: text.slice(i, i + chunkSize),
        index: i / chunkSize,
        metadata: { ...doc.metadata },
      });
    }
  }
  return chunks;
}

interface EmbeddingMaterial {
  itemId: string;
  chunks: DocumentChunk[];
}

async function buildEmbeddingInput(
  itemId: string,
  chunks: DocumentChunk[],
): Promise<EmbeddingMaterial> {
  return { itemId, chunks };
}

async function writeItemMaterial(
  _baseId: string,
  _itemId: string,
  _material: EmbeddingMaterial,
): Promise<void> {
  return;
}

async function updateItemStatus(_itemId: string, _status: string): Promise<void> {
  return;
}

registerHandlerFactory(WorkflowJobType.INDEX_DOCUMENTS, createIndexDocumentsHandler);
export { createIndexDocumentsHandler };