/**
 * goalBoot — Goal 主对话模式启动接线（main.ts 单点调用）
 * 职责：建表（幂等）→ 旧行迁移 → 宿主配置 → 命令通道接线 → active 残留重挂（不自动续跑）
 */

import { aiLogger } from '../../../logger';
import {
  ensureGoalModeSchema,
  migrateLegacyGoalRows,
  listMountedGoalStates,
  listGoalStatesByWorkspace,
  getGoalStateById,
} from './goalModeStore';
import {
  configureGoalModeHost,
  remountGoalForThread,
  getGoalModeRuntimeForThread,
  readGoalThreadWorkspaceId,
} from './goalModeHost';
import { initGoalCommandHost } from './goalRpcHost';
import type { GoalCommandDeps } from './goalCommandsCore';

/**
 * Goal 模式启动入口（app 初始化序列、KnexDatabase.connect 之后调用）
 * 全程容错：goal 框架异常不阻断应用启动
 */
export async function initGoalFrameworkOnBoot(): Promise<void> {
  try {
    // info 建表（幂等）+ 旧枚举行一次性迁移（幂等）
    await ensureGoalModeSchema();
    const migrated = await migrateLegacyGoalRows();
    if (migrated > 0) {
      aiLogger.info(`[goalBoot] 旧 goal 行迁移完成: ${migrated} 条`);
    }
    // info 宿主配置：sendHidden/emitGoalUpdated/续跑派发统一经动态 import chatRpc 注入（防模块环）
    const { requestGoalContinuation, pushGoalUpdatedEvent } = await import(
      '../../../nodeServer/server/ideAsync/chatRpc'
    );
    configureGoalModeHost({
      sendHidden: async (threadId, message) => {
        // info budget-limit steer（PAR-21）：budget-limited 状态注入轮即软收口指引；
        // info 派发走续跑调度器（注入段按 budget-limited 状态渲染 budget-limit 模板）
        aiLogger.info(
          `[goalMode] steer 派发: thread=${threadId}, type=${message.customType}`,
        );
        requestGoalContinuation(threadId);
      },
      emitGoalUpdated: (threadId, goal, state) => {
        // info 目标状态变更实时推送到线程所在窗口；渲染层状态条据此更新
        pushGoalUpdatedEvent(threadId, goal, state);
      },
    });
    // info 命令通道接线：runtimeFor 直读宿主挂载（chatRpc interceptGoalCommand 已先 ensure）
    // info onGoalStarted 接 chatRpc 续跑调度器（/goal start 成功后立即派发首轮 continuation）
    const commandDeps: GoalCommandDeps = {
      runtimeFor: (threadId) => getGoalModeRuntimeForThread(threadId),
      // info workspaceId 与宿主挂载同口径（chatRpc ensure 时解析的 folder: 键），防落库/查询键漂移
      workspaceIdFor: (threadId) =>
        readGoalThreadWorkspaceId(threadId) ?? `thread:${threadId}`,
      listStates: async (workspaceId) => listGoalStatesByWorkspace(workspaceId),
      getStateById: async (goalId) => getGoalStateById(goalId),
      onGoalStarted: (threadId) => requestGoalContinuation(threadId),
    };
    initGoalCommandHost(commandDeps);
    // info 恢复重挂：active/budget-limited/paused/complete 残留挂回内存（PAR-19 preserveActiveGoal；
    // info 不自动续跑——等用户下一条消息或恢复动作触发，避免静默消耗）
    const mounts = await listMountedGoalStates();
    for (const entry of mounts) {
      await remountGoalForThread(entry.threadId, entry.workspaceId).catch((err) => {
        aiLogger.warn(
          `[goalBoot] 重挂失败 thread=${entry.threadId}: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
    }
    if (mounts.length > 0) {
      aiLogger.info(`[goalBoot] Goal 恢复重挂完成: ${mounts.length} 个目标`);
    }
    aiLogger.info('[goalBoot] Goal 主对话模式启动完成');
  } catch (err) {
    aiLogger.warn(
      `[goalBoot] Goal 框架初始化跳过: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}
