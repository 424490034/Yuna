// info 任务处理器
// info 实现各类型任务的具体执行逻辑，供 JobManager 调度
import type { Job } from './JobTypes';
import { reindexBase, reindexItem } from './ReindexService';
import { resolveItemFilePath } from './KnowledgePathStorage';
import { knowledgeWorkflowService } from './KnowledgeWorkflowService';
import { AIKnowledgeStore } from '../../../nodeServer/store/ai/knowledge';
import { knowledgeIndexStoreCache } from './KnowledgeIndexStoreCache';
import { aiLogger } from '../../../logger';
import { jobManager } from './JobManager';

// info 处理全量重新索引任务
// info 先扫描目录导入新增文件（按文件名去重），再对既有知识项执行重建
export async function handleReindexJob(job: Job): Promise<void> {
  aiLogger.info(`[JobHandler] 开始全量重新索引: baseId=${job.baseId}`);
  jobManager.throwIfCancelled(job.id);

  jobManager.updateJobProgress(job.id, 5, '扫描目录中...');

  // info 追加目录扫描：新增文件按文件名去重后入队索引
  const scan = await knowledgeWorkflowService.scanDirectory(job.baseId);
  jobManager.throwIfCancelled(job.id);

  jobManager.updateJobProgress(
    job.id,
    10,
    `目录扫描完成: 新增 ${scan.imported} 项，跳过 ${scan.skipped} 项，准备重建索引...`,
  );

  const summary = await reindexBase(job.baseId, (progress, message) => {
    // info 映射重建进度（0-100）到整体进度范围（10-100）
    const mappedProgress = 10 + Math.round(progress * 0.9);
    jobManager.updateJobProgress(job.id, mappedProgress, message);
  });
  jobManager.throwIfCancelled(job.id);

  jobManager.updateJobProgress(
    job.id,
    100,
    `重建完成: 成功 ${summary.successCount}/${summary.total}，失败 ${summary.failedCount}；扫描新增 ${scan.imported}，跳过 ${scan.skipped}`,
  );

  aiLogger.info(
    `[JobHandler] 全量重新索引完成: baseId=${job.baseId}, total=${summary.total}, success=${summary.successCount}, failed=${summary.failedCount}, imported=${scan.imported}`,
  );
}

// info 处理单条重新索引任务
export async function handleReindexItemJob(job: Job): Promise<void> {
  if (!job.itemId) {
    throw new Error('重新索引任务缺少 itemId');
  }

  aiLogger.info(
    `[JobHandler] 开始重新索引项: baseId=${job.baseId}, itemId=${job.itemId}`,
  );
  jobManager.throwIfCancelled(job.id);

  jobManager.updateJobProgress(job.id, 10, '准备中...');

  const base = await AIKnowledgeStore.getKnowledgeDetail(job.baseId);
  jobManager.throwIfCancelled(job.id);
  if (!base) {
    throw new Error(`知识库不存在: baseId=${job.baseId}`);
  }

  jobManager.updateJobProgress(job.id, 20, '读取知识项中...');

  const item = await AIKnowledgeStore.getItemById(job.itemId);
  jobManager.throwIfCancelled(job.id);
  if (!item) {
    throw new Error(`知识项不存在: itemId=${job.itemId}`);
  }

  // info 统一解析源文件路径：source 目录优先、rootPath 兜底（缺失时抛出明确错误）
  const filePath = resolveItemFilePath(base, item).fullPath;

  await reindexItem(base, job.itemId, filePath, (progress, message) => {
    // info 映射 reindexItem 内部进度（0-100）到整体进度范围（20-100）
    const mappedProgress = 20 + Math.round(progress * 0.8);
    jobManager.updateJobProgress(job.id, mappedProgress, message);
  });
  jobManager.throwIfCancelled(job.id);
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
  jobManager.throwIfCancelled(job.id);

  jobManager.updateJobProgress(job.id, 30, '获取知识块中...');

  // info 获取知识块列表（在删除前获取）
  const chunks = await AIKnowledgeStore.getChunksByItemId(job.itemId);
  jobManager.throwIfCancelled(job.id);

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
  jobManager.throwIfCancelled(job.id);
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
  jobManager.throwIfCancelled(job.id);

  jobManager.updateJobProgress(job.id, 10, '准备中...');

  const base = await AIKnowledgeStore.getKnowledgeDetail(job.baseId);
  jobManager.throwIfCancelled(job.id);
  if (!base) {
    throw new Error(`知识库不存在: baseId=${job.baseId}`);
  }

  jobManager.updateJobProgress(job.id, 20, '读取知识项中...');

  const item = await AIKnowledgeStore.getItemById(job.itemId);
  jobManager.throwIfCancelled(job.id);
  if (!item) {
    throw new Error(`知识项不存在: itemId=${job.itemId}`);
  }

  // info 统一解析源文件路径：source 目录优先、rootPath 兜底（缺失时抛出明确错误）
  const filePath = resolveItemFilePath(base, item).fullPath;

  await reindexItem(base, job.itemId, filePath, (progress, message) => {
    // info 映射 reindexItem 内部进度（0-100）到整体进度范围（20-100）
    const mappedProgress = 20 + Math.round(progress * 0.8);
    jobManager.updateJobProgress(job.id, mappedProgress, message);
  });
  jobManager.throwIfCancelled(job.id);
}

// info 处理目录扫描任务
// info 扫描 rootPath 下的受支持文件、按文件名去重后批量建项并逐项入队索引
export async function handleScanJob(job: Job): Promise<void> {
  aiLogger.info(`[JobHandler] 开始目录扫描: baseId=${job.baseId}`);
  jobManager.throwIfCancelled(job.id);

  jobManager.updateJobProgress(job.id, 5, '统计目录文件中...');

  const result = await knowledgeWorkflowService.scanDirectory(job.baseId);
  jobManager.throwIfCancelled(job.id);

  jobManager.updateJobProgress(
    job.id,
    100,
    `扫描完成: 共 ${result.total} 个文件，新增 ${result.imported} 项，跳过 ${result.skipped} 项`,
  );

  aiLogger.info(
    `[JobHandler] 目录扫描完成: baseId=${job.baseId}, total=${result.total}, imported=${result.imported}, skipped=${result.skipped}`,
  );
}