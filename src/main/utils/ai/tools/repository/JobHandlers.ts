// info 任务处理器
// info 实现各类型任务的具体执行逻辑，供 JobManager 调度
import path from 'path';
import type { Job } from './JobTypes';
import { reindexBase, reindexItem } from './ReindexService';
import { AIKnowledgeStore } from '../../../nodeServer/store/ai/knowledge';
import { knowledgeIndexStoreCache } from './KnowledgeIndexStoreCache';
import { aiLogger } from '../../../logger';
import { jobManager } from './JobManager';

// info 处理全量重新索引任务
export async function handleReindexJob(job: Job): Promise<void> {
  aiLogger.info(`[JobHandler] 开始全量重新索引: baseId=${job.baseId}`);

  jobManager.updateJobProgress(job.id, 10, '准备全量重新索引...');

  await reindexBase(job.baseId, (progress, message) => {
    jobManager.updateJobProgress(job.id, progress, message);
  });
}

// info 处理单条重新索引任务
export async function handleReindexItemJob(job: Job): Promise<void> {
  if (!job.itemId) {
    throw new Error('重新索引任务缺少 itemId');
  }

  aiLogger.info(
    `[JobHandler] 开始重新索引项: baseId=${job.baseId}, itemId=${job.itemId}`,
  );

  jobManager.updateJobProgress(job.id, 10, '准备中...');

  const base = await AIKnowledgeStore.getKnowledgeDetail(job.baseId);
  if (!base) {
    throw new Error(`知识库不存在: baseId=${job.baseId}`);
  }

  jobManager.updateJobProgress(job.id, 20, '读取知识项中...');

  const item = await AIKnowledgeStore.getItemById(job.itemId);
  if (!item) {
    throw new Error(`知识项不存在: itemId=${job.itemId}`);
  }

  // info 确定文件完整路径：绝对路径直接使用，相对路径拼接 rootPath
  const filePath = path.isAbsolute(item.path)
    ? item.path
    : path.join(base.rootPath, item.path);

  await reindexItem(base, job.itemId, filePath, (progress, message) => {
    // info 映射 reindexItem 内部进度（0-100）到整体进度范围（20-100）
    const mappedProgress = 20 + Math.round(progress * 0.8);
    jobManager.updateJobProgress(job.id, mappedProgress, message);
  });
}

// info 处理删除知识项任务
// info 先清理向量索引，再删除知识项记录
export async function handleDeleteItemJob(job: Job): Promise<void> {
  if (!job.itemId) {
    throw new Error('删除任务缺少 itemId');
  }

  aiLogger.info(
    `[JobHandler] 开始删除知识项: baseId=${job.baseId}, itemId=${job.itemId}`,
  );

  jobManager.updateJobProgress(job.id, 30, '获取知识块中...');

  // info 获取知识块列表（在删除前获取）
  const chunks = await AIKnowledgeStore.getChunksByItemId(job.itemId);

  jobManager.updateJobProgress(job.id, 50, '清理向量索引中...');

  // info 清理向量索引
  const baseIdStr = String(job.baseId);
  const indexStore = knowledgeIndexStoreCache.get(baseIdStr);
  try {
    if (chunks.length > 0) {
      await indexStore.deleteByChunkIds(chunks.map((c) => c.id));
    }
  } finally {
    // info 无需手动关闭，由 KnowledgeIndexStoreCache 统一管理生命周期
  }

  // info 删除知识项及其关联的知识块
  jobManager.updateJobProgress(job.id, 80, '删除知识项中...');
  await AIKnowledgeStore.deleteItem(job.itemId);

  jobManager.updateJobProgress(job.id, 100, '删除完成');
  aiLogger.info(
    `[JobHandler] 删除完成: baseId=${job.baseId}, itemId=${job.itemId}`,
  );
}

// info 处理添加知识项任务
// info 根据知识项路径重建索引
export async function handleAddItemJob(job: Job): Promise<void> {
  if (!job.itemId) {
    throw new Error('添加任务缺少 itemId');
  }

  aiLogger.info(
    `[JobHandler] 开始索引新知识项: baseId=${job.baseId}, itemId=${job.itemId}`,
  );

  jobManager.updateJobProgress(job.id, 10, '准备中...');

  const base = await AIKnowledgeStore.getKnowledgeDetail(job.baseId);
  if (!base) {
    throw new Error(`知识库不存在: baseId=${job.baseId}`);
  }

  jobManager.updateJobProgress(job.id, 20, '读取知识项中...');

  const item = await AIKnowledgeStore.getItemById(job.itemId);
  if (!item) {
    throw new Error(`知识项不存在: itemId=${job.itemId}`);
  }

  // info 确定文件完整路径：绝对路径直接使用，相对路径拼接 rootPath
  const filePath = path.isAbsolute(item.path)
    ? item.path
    : path.join(base.rootPath, item.path);

  await reindexItem(base, job.itemId, filePath, (progress, message) => {
    // info 映射 reindexItem 内部进度（0-100）到整体进度范围（20-100）
    const mappedProgress = 20 + Math.round(progress * 0.8);
    jobManager.updateJobProgress(job.id, mappedProgress, message);
  });
}