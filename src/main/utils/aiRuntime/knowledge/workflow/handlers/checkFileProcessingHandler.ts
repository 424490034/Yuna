// info 检查文件处理结果处理器
// info 轮询文件处理（如文档转 Markdown）的结果

import { WorkflowJobType, type WorkflowJobHandler } from '../types';
import { registerHandlerFactory } from './types';

// info 最大轮询次数（5 秒间隔，最长约 30 分钟）
const MAX_POLL_ROUNDS = 360;
// info 轮询间隔（毫秒）
const POLL_INTERVAL_MS = 5000;

function createCheckFileProcessingHandler(): WorkflowJobHandler {
  return {
    type: WorkflowJobType.CHECK_FILE_PROCESSING,
    defaultConcurrency: 5,
    timeoutMs: 2 * 60 * 1000, // 2 分钟（单次轮询）
    maxRetries: 3,
    retryBaseDelayMs: 1000,

    async execute(job, context) {
      const { baseId: _baseId, itemId, payload } = job;
      const fileProcessingJobId = payload.fileProcessingJobId as string;
      const pollRound = (payload.pollRound as number) || 0;

      context.log('info', `Checking file processing result for item ${itemId}, round ${pollRound}`);

      // info 步骤 1：检查项是否已删除
      context.reportProgress(10, 'waiting');
      const item = await loadCheckItem(itemId);
      if (!item || item.status === 'deleting') {
        context.log('info', `Item ${itemId} is deleted, cancelling`);
        await cancelFileProcessingJob(fileProcessingJobId);
        return { status: 'completed', detail: { skipped: true, reason: 'item_deleted' } };
      }

      // info 步骤 2：获取文件处理作业状态
      context.reportProgress(30, 'waiting');
      const processingResult = await getFileProcessingResult(fileProcessingJobId);

      // info 步骤 3：检查是否超时
      if (pollRound >= MAX_POLL_ROUNDS) {
        context.log('error', `File processing timed out for item ${itemId}`);
        await markItemFailed(itemId, 'file_processing_timeout');
        return { status: 'failed', error: 'File processing timed out' };
      }

      // info 步骤 4：根据结果决定下一步
      if (processingResult.status === 'completed') {
        context.reportProgress(60, 'done');
        // info 更新项的相对路径，然后调度索引
        await updateItemProcessedPath(itemId, processingResult.relativePath ?? '');
        context.reportProgress(100, 'done');
        return {
          status: 'completed',
          detail: { processed: true, relativePath: processingResult.relativePath },
        };
      }

      if (processingResult.status === 'failed') {
        context.log('error', `File processing failed for item ${itemId}`);
        await markItemFailed(itemId, 'file_processing_failed');
        return { status: 'failed', error: `File processing failed: ${processingResult.error}` };
      }

      // info 步骤 5：未完成，需要继续轮询
      // info 由调用方决定如何调度下一轮
      context.reportProgress(100, 'waiting');
      return {
        status: 'completed',
        detail: {
          needsRetry: true,
          fileProcessingJobId,
          nextPollRound: pollRound + 1,
          pollIntervalMs: POLL_INTERVAL_MS,
        },
      };
    },
  };
}

interface FileProcessingResult {
  status: 'pending' | 'running' | 'completed' | 'failed';
  relativePath?: string;
  error?: string;
}

async function loadCheckItem(_itemId: string): Promise<{ status: string } | null> {
  return { status: 'processing' };
}

async function getFileProcessingResult(_jobId: string): Promise<FileProcessingResult> {
  return { status: 'completed', relativePath: 'processed/file.md' };
}

async function cancelFileProcessingJob(_jobId: string): Promise<void> {
  return;
}

async function updateItemProcessedPath(_itemId: string, _relativePath: string): Promise<void> {
  return;
}

async function markItemFailed(_itemId: string, _error: string): Promise<void> {
  return;
}

registerHandlerFactory(WorkflowJobType.CHECK_FILE_PROCESSING, createCheckFileProcessingHandler);
export { createCheckFileProcessingHandler };