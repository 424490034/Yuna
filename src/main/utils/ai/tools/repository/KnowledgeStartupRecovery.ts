// info 知识库启动恢复服务
// info 应用启动时，将所有中断的索引项标记为失败，并恢复中断的删除操作
import { AIKnowledgeStore } from '../../../nodeServer/store/ai/knowledge';
import { jobManager } from './JobManager';
import { aiLogger } from '../../../logger';

class KnowledgeStartupRecoveryClass {
  // info 执行恢复操作
  // info 将所有处于中间状态的知识项标记为失败
  async recover(): Promise<void> {
    await this.recoverInterruptedItems();
    await this.recoverDeletingItems();
  }

  // info 恢复中断的索引项
  // info 将 preparing/processing/reading/embedding 状态项标记为 failed
  private async recoverInterruptedItems(): Promise<void> {
    try {
      // info 分页获取所有知识库，确保不遗漏
      let page = 1;
      const PAGE_SIZE = 100;
      let total = 0;
      do {
        const result = await AIKnowledgeStore.getKnowledgeList(page, PAGE_SIZE);
        const list = result.list || [];
        if (page === 1) {
          total = result.total || 0;
        }

        for (const base of list) {
          const items = await AIKnowledgeStore.getItemsByBaseId(base.id);
          const interruptedStates = ['preparing', 'processing', 'reading', 'embedding'];

          for (const item of items) {
            if (interruptedStates.includes(item.status)) {
              aiLogger.warn(`[KnowledgeStartupRecovery] 恢复中断项: ${item.name} (${item.id}), 状态: ${item.status}`);
              await AIKnowledgeStore.updateItem(item.id, {
                status: 'failed',
                error: '应用关闭导致索引中断，请重新索引',
                errorCode: 'indexing_interrupted',
              });
            }
          }
        }

        page++;
      } while ((page - 1) * PAGE_SIZE < total);
    } catch (error) {
      aiLogger.error(`[KnowledgeStartupRecovery] 恢复索引中断项失败: ${String(error)}`);
    }
  }

  // info 恢复中断的删除操作
  // info 查找处于 deleting 状态的知识项，重新入队删除任务完成清理
  private async recoverDeletingItems(): Promise<void> {
    try {
      // info 分页获取所有知识库
      let page = 1;
      const PAGE_SIZE = 100;
      let total = 0;
      do {
        const result = await AIKnowledgeStore.getKnowledgeList(page, PAGE_SIZE);
        const list = result.list || [];
        if (page === 1) {
          total = result.total || 0;
        }

        for (const base of list) {
          const items = await AIKnowledgeStore.getItemsByBaseId(base.id);
          const deletingItems = items.filter((item) => item.status === 'deleting');

          for (const item of deletingItems) {
            aiLogger.warn(
              `[KnowledgeStartupRecovery] 恢复中断删除: ${item.name} (${item.id}), baseId=${base.id}`,
            );
            // info 重新入队删除任务，使用幂等键防止重复
            jobManager
              .enqueueJob('delete-item', base.id, item.id, `recovery-delete-${base.id}-${item.id}`)
              .catch((err) => {
                aiLogger.error(
                  `[KnowledgeStartupRecovery] 恢复删除任务入队失败: itemId=${item.id}, error=${String(err)}`,
                );
              });
          }
        }

        page++;
      } while ((page - 1) * PAGE_SIZE < total);
    } catch (error) {
      aiLogger.error(`[KnowledgeStartupRecovery] 恢复删除操作失败: ${String(error)}`);
    }
  }
}

export const knowledgeStartupRecovery = new KnowledgeStartupRecoveryClass();