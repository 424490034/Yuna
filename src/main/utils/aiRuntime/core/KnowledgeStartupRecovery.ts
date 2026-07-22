// info 知识库启动恢复服务
// info 应用启动时，将所有中断的索引项（processing/reading/embedding）标记为 failed
// info 防止"僵尸"索引任务残留，确保下次索引时不会出现状态冲突
import { AIKnowledgeStore } from '../../nodeServer/store/ai/knowledge';
import { StoreStorageKey } from '../../../consts';
import { aiLogger } from '../../logger';
import type { AIKnowledgeItem } from '../../nodeServer/types/ai/knowledgeType';

// info 启动恢复结果
export interface RecoveryResult {
  total: number; // 扫描到的中断项总数
  recovered: number; // 成功标记为 failed 的数量
  failed: number; // 处理失败的数量
}

export class KnowledgeStartupRecovery {
  // info 执行启动恢复
  // info 扫描所有 processing/reading/embedding 状态的知识项，标记为 failed
  static async run(): Promise<RecoveryResult> {
    // 中断状态列表（不包含 preparing，该状态属于初始化阶段，不涉及索引进程）
    const interruptedStates = ['processing', 'reading', 'embedding'];

    try {
      // 直接查询所有中断状态的知识项，避免逐库遍历
      const result = await AIKnowledgeStore.querySql<AIKnowledgeItem>({
        name: StoreStorageKey.AIKnowledgeItemStore,
        where: [
          'status',
          'in',
          interruptedStates,
        ] as unknown as (string | number | boolean | number[])[],
        page: 1,
        pageSize: 10000,
      });

      const items = result.list;
      const total = items.length;
      let recovered = 0;
      let failed = 0;

      for (const item of items) {
        try {
          await AIKnowledgeStore.updateItem(item.id, {
            status: 'failed',
            error: '索引进程中断（启动恢复）',
          });
          aiLogger.warn(
            `[KnowledgeStartupRecovery] 恢复中断项: ${item.name} (${item.id}), 状态: ${item.status}`,
          );
          recovered++;
        } catch (err) {
          aiLogger.error(
            `[KnowledgeStartupRecovery] 恢复失败: itemId=${item.id}, error=${String(err)}`,
          );
          failed++;
        }
      }

      aiLogger.info(
        `[KnowledgeStartupRecovery] 启动恢复完成: ${recovered}/${total} 项已恢复`,
      );

      return { total, recovered, failed };
    } catch (error) {
      aiLogger.error(
        `[KnowledgeStartupRecovery] 查询中断项失败: ${String(error)}`,
      );
      return { total: 0, recovered: 0, failed: 0 };
    }
  }
}