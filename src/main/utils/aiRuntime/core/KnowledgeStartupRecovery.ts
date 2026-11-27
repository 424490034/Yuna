// info 知识库启动恢复服务
// info 应用启动时，将所有中断的索引项（processing/reading/embedding）标记为 failed
// info 索引对账属重活，推迟到启动关键路径之后执行，避免阻塞首屏
import { AIKnowledgeStore } from '../../nodeServer/store/ai/knowledge';
import { StoreStorageKey } from '../../../consts';
import { aiLogger } from '../../logger';
import type { AIKnowledgeItem } from '../../nodeServer/types/ai/knowledgeType';
import type { KnowledgeIndexHealth } from '../../ai/tools/repository/KnowledgeIndexReconcileService';

// info 启动恢复结果
export interface RecoveryResult {
  total: number; // 扫描到的中断项总数
  recovered: number; // 成功标记为 failed 的数量
  failed: number; // 处理失败的数量
  inconsistentItems: number; // 索引对账发现并已入队重索引的问题项数量
  indexHealScheduled: boolean; // 索引对账是否已延后调度
}

// info 中断项标记结果
interface InterruptedMarkResult {
  total: number;
  recovered: number;
  failed: number;
}

// info 启动恢复选项（测试可注入调度器以确定性验证执行顺序）
export interface RecoveryRunOptions {
  deferIndexHeal?: boolean;
  schedule?: (task: () => void) => void;
}

// info 预热让出控制器（最小结构，避免与预热协调器形成类型依赖）
export interface RecoveryPrewarmSlicer {
  // info 分片到期或预算耗尽时让出；预算耗尽返回 false 应停止
  yieldIfDue: () => Promise<boolean>;
}

// info 默认延后调度：下一个宏任务执行，确保本次恢复先返回
function scheduleToNextMacrotask(task: () => void): void {
  setTimeout(task, 0);
}

export class KnowledgeStartupRecovery {
  // info 索引对账的进行中 Promise（供业务与测试等待）
  private static indexHealPromise: Promise<number> | null = null;

  // info 执行启动恢复：先快速标记中断项，再延后执行索引对账
  static async run(options?: RecoveryRunOptions): Promise<RecoveryResult> {
    const markResult = await KnowledgeStartupRecovery.failInterruptedItems();
    const deferIndexHeal = options?.deferIndexHeal ?? true;

    if (!deferIndexHeal) {
      const inconsistentItems = await KnowledgeStartupRecovery.healIndexInconsistencies();
      return { ...markResult, inconsistentItems, indexHealScheduled: false };
    }

    KnowledgeStartupRecovery.scheduleIndexHeal(options?.schedule);
    aiLogger.info(
      `[KnowledgeStartupRecovery] 中断项恢复完成: ${markResult.recovered}/${markResult.total} 项已恢复，索引对账已延后`,
    );
    return { ...markResult, inconsistentItems: 0, indexHealScheduled: true };
  }

  // info 启动预热：只读巡检索引一致性，按分片让出主线程（不触发修复，不改业务状态）
  static async prewarmIndexConsistency(slicer?: RecoveryPrewarmSlicer): Promise<number> {
    const unhealthy = await KnowledgeStartupRecovery.inspectReconcileHealth();
    // info 巡检结果逐库处理，分片间让出主线程
    for (let index = 0; index < unhealthy.length; index += 1) {
      if (slicer && !(await slicer.yieldIfDue())) {
        break;
      }
    }
    return unhealthy.length;
  }

  // info 等待延后的索引对账完成；未调度时返回 null
  static getIndexHealPromise(): Promise<number> | null {
    return KnowledgeStartupRecovery.indexHealPromise;
  }

  // info 重置延后对账状态（仅测试使用）
  static resetIndexHealForTests(): void {
    KnowledgeStartupRecovery.indexHealPromise = null;
  }

  // info 扫描所有 processing/reading/embedding 状态的知识项并标记为 failed
  private static async failInterruptedItems(): Promise<InterruptedMarkResult> {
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

      return { total, recovered, failed };
    } catch (error) {
      aiLogger.error(
        `[KnowledgeStartupRecovery] 查询中断项失败: ${String(error)}`,
      );
      return { total: 0, recovered: 0, failed: 0 };
    }
  }

  // info 调度索引对账到启动之后执行，并记录 Promise 供等待
  private static scheduleIndexHeal(schedule?: (task: () => void) => void): void {
    const scheduler = schedule ?? scheduleToNextMacrotask;
    KnowledgeStartupRecovery.indexHealPromise = new Promise<number>((resolve) => {
      scheduler(() => {
        KnowledgeStartupRecovery.healIndexInconsistencies()
          .then((repairedItems) => resolve(repairedItems))
          .catch(() => resolve(0));
      });
    });
  }

  // info 只读巡检索引一致性（动态导入避免模块级循环依赖）
  private static async inspectReconcileHealth(): Promise<KnowledgeIndexHealth[]> {
    const { knowledgeIndexReconcileService } = await import(
      '../../ai/tools/repository/KnowledgeIndexReconcileService'
    );
    return knowledgeIndexReconcileService.inspectAllUnhealthy();
  }

  // info 索引对账自愈：巡检各知识库的索引一致性，对问题知识项入队重索引
  // info 对账失败不影响启动流程，整体容错
  private static async healIndexInconsistencies(): Promise<number> {
    try {
      // info 动态导入避免 aiRuntime/core 与 ai/tools/repository 形成模块级循环依赖
      const { knowledgeIndexReconcileService } = await import(
        '../../ai/tools/repository/KnowledgeIndexReconcileService'
      );

      const unhealthy = await knowledgeIndexReconcileService.inspectAllUnhealthy();
      let repairedItems = 0;

      for (const health of unhealthy) {
        const result = await knowledgeIndexReconcileService.repairBase(
          health.baseId,
          health,
        );
        repairedItems += result.reindexedItemIds.length;
      }

      if (unhealthy.length > 0) {
        aiLogger.warn(
          `[KnowledgeStartupRecovery] 索引对账完成: ${unhealthy.length} 个知识库存在索引问题，已入队重索引 ${repairedItems} 项`,
        );
      }

      return repairedItems;
    } catch (error) {
      aiLogger.warn(
        `[KnowledgeStartupRecovery] 索引对账自愈跳过: ${String(error)}`,
      );
      return 0;
    }
  }
}
