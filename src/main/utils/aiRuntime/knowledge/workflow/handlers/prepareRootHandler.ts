// info 准备根节点处理器
// info 展开目录型知识项（扫描源文件系统，创建子项）

import { WorkflowJobType, type WorkflowJobHandler } from '../types';
import { registerHandlerFactory } from './types';

function createPrepareRootHandler(): WorkflowJobHandler {
  return {
    type: WorkflowJobType.PREPARE_ROOT,
    defaultConcurrency: 5,
    timeoutMs: 10 * 60 * 1000, // 10 分钟
    maxRetries: 3,
    retryBaseDelayMs: 2000,

    async execute(job, context) {
      const { baseId, itemId } = job;

      context.log('info', `Starting prepare-root for item ${itemId} in base ${baseId}`);

      // info 步骤 1：加载项，检查是否已删除或不存在
      context.reportProgress(10, 'scanning');
      const item = await loadKnowledgeItem(itemId);
      if (!item || item.status === 'deleting') {
        context.log('info', `Item ${itemId} is deleted or gone, skipping`);
        return { status: 'completed', detail: { skipped: true, reason: 'item_gone' } };
      }

      if (item.type !== 'directory') {
        context.log('info', `Item ${itemId} is not a directory, skipping`);
        return { status: 'completed', detail: { skipped: true, reason: 'not_directory' } };
      }

      // info 步骤 2：在锁内展开目录
      context.reportProgress(30, 'scanning');
      const release = await context.acquireLock(baseId);
      try {
        // info 删除上一次展开的子项
        await deletePreviousLeafExpansion(baseId, itemId);
        context.reportProgress(50, 'scanning');

        // info 扫描源文件系统，创建子项
        const children = await scanDirectoryForChildren(baseId, itemId, item.data);
        context.reportProgress(80, 'enqueuing');

        // info 调度子项处理
        for (const child of children) {
          await scheduleChildItem(baseId, child);
        }

        context.reportProgress(100, 'done');
        return {
          status: 'completed',
          detail: { childrenCount: children.length },
        };
      } finally {
        release();
      }
    },
  };
}

// info 模拟：加载知识项
async function loadKnowledgeItem(_itemId: string): Promise<{ type: string; status: string; data: Record<string, unknown> } | null> {
  // info 实际项目中将从数据库加载
  return { type: 'directory', status: 'preparing', data: { source: '/path/to/dir' } };
}

// info 模拟：删除上一次展开的子项
async function deletePreviousLeafExpansion(_baseId: string, _itemId: string): Promise<void> {
  // info 实际项目中将删除向量、文件、行
  return;
}

// info 模拟：扫描目录，创建子项
async function scanDirectoryForChildren(
  baseId: string,
  itemId: string,
  _data: Record<string, unknown>,
): Promise<Array<{ baseId: string; parentId: string; type: string; source: string }>> {
  // info 实际项目中将扫描文件系统
  return [
    { baseId, parentId: itemId, type: 'file', source: 'file1.txt' },
    { baseId, parentId: itemId, type: 'file', source: 'file2.md' },
  ];
}

// info 模拟：调度子项处理
async function scheduleChildItem(_baseId: string, _child: Record<string, unknown>): Promise<void> {
  // info 实际项目中将调用 scheduleItem()
  return;
}

registerHandlerFactory(WorkflowJobType.PREPARE_ROOT, createPrepareRootHandler);
export { createPrepareRootHandler };