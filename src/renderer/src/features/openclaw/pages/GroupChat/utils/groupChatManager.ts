/**
 * 群聊管理器工具
 * 参照 AutoGen GroupChatManager 与 LangGraph checkpoint 设计
 * 提供策略别名解析、编排快照创建和人工决策点创建能力
 */
import type {
  DAGGraphSnapshot,
  HumanDecisionAction,
  HumanDecisionPoint,
  OrchestrationExecution,
  OrchestrationSnapshot,
  OrchestrationStrategy,
  OrchestrationStrategyReference,
  PendingErrorInfo,
} from '../types/orchestration';
import { getRoomTopicManager } from './roomTopicManager';

/* 创建编排快照参数 */
interface CreateSnapshotParams {
  /* 编排执行记录 */
  execution: OrchestrationExecution;
  /* DAG图快照 */
  dag: DAGGraphSnapshot | null;
  /* 等待队列 */
  pendingQueue: string[];
  /* 运行中的子任务 */
  runningSubTasks: string[];
  /* 待处理错误 */
  pendingErrors: Record<string, PendingErrorInfo>;
  /* 可恢复节点ID */
  resumeFromNodeId?: string | null;
  /* 最后错误信息 */
  lastError?: string | null;
  /* 版本号 */
  revision?: number;
}

/* 创建人工决策点参数 */
interface CreateHumanDecisionPointParams {
  /* 房间ID */
  roomId: string;
  /* 任务ID */
  taskId: string;
  /* 子任务ID */
  subTaskId: string | null;
  /* 决策原因 */
  reason: string;
  /* 可用动作 */
  availableActions: HumanDecisionAction[];
}

/* 群聊管理器 */
export class GroupChatManager {
  /* 策略别名映射 */
  private readonly strategyAliasMap: Record<
    OrchestrationStrategyReference,
    OrchestrationStrategy
  > = {
    auto: 'auto',
    sequential: 'sequential',
    parallel: 'parallel',
    manual: 'manual',
    selector: 'auto',
    roundRobin: 'sequential',
    graphFlow: 'parallel',
    swarm: 'auto',
  };

  /* 房间主题管理器 */
  private readonly roomTopicManager = getRoomTopicManager();

  /* 解析策略别名 */
  resolveStrategy(strategy: string): OrchestrationStrategy | null {
    return this.strategyAliasMap[strategy as OrchestrationStrategyReference] ?? null;
  }

  /* 创建编排快照 */
  createSnapshot(params: CreateSnapshotParams): OrchestrationSnapshot {
    const now = Date.now();
    const revision =
      params.revision ??
      this.roomTopicManager.getTopic(params.execution.roomId).revision + 1;
    const snapshot: OrchestrationSnapshot = {
      id: `orch_snapshot_${params.execution.taskId}_${revision}_${now}`,
      taskId: params.execution.taskId,
      roomId: params.execution.roomId,
      revision,
      execution: structuredClone(params.execution),
      dag: params.dag ? structuredClone(params.dag) : null,
      pendingQueue: [...params.pendingQueue],
      runningSubTasks: [...params.runningSubTasks],
      pendingErrors: structuredClone(params.pendingErrors),
      resumeFromNodeId: params.resumeFromNodeId ?? null,
      lastError: params.lastError ?? null,
      createdAt: now,
      updatedAt: now,
    };
    this.roomTopicManager.publish({
      roomId: params.execution.roomId,
      type: 'orchestration.snapshot',
      source: 'manager',
      payload: { snapshot },
    });
    return snapshot;
  }

  /* 创建人工决策点 */
  createHumanDecisionPoint(params: CreateHumanDecisionPointParams): HumanDecisionPoint {
    const now = Date.now();
    const decisionPoint: HumanDecisionPoint = {
      id: `human_decision_${params.taskId}_${params.subTaskId ?? 'task'}_${now}`,
      roomId: params.roomId,
      taskId: params.taskId,
      subTaskId: params.subTaskId,
      reason: params.reason,
      availableActions: params.availableActions,
      appliedAt: null,
      operator: null,
      createdAt: now,
    };
    this.roomTopicManager.publish({
      roomId: params.roomId,
      type: 'human.decision_requested',
      source: 'manager',
      payload: { decisionPoint },
    });
    return decisionPoint;
  }
}

/* 单例群聊管理器 */
const groupChatManager = new GroupChatManager();

/* 获取群聊管理器 */
export const getGroupChatManager = () => groupChatManager;
