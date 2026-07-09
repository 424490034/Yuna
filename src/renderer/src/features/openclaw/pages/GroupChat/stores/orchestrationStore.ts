/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * 编排执行 Store
 * Zustand状态管理，含DAG图、编排执行、并发控制、错误处理
 * 参照CrewAI的Process模式和LangGraph Supervisor设计
 */
import { create } from 'zustand';
import type {
  OrchestrationExecution,
  SubTaskExecution,
  PendingErrorInfo,
  DAGGraphSnapshot,
  OrchestrationSnapshot,
  HumanDecisionPoint,
} from '../types/orchestration';
import { getGroupChatManager } from '../utils/groupChatManager';

/* 编排Store状态 */
interface OrchestrationState {
  /* 当前编排执行 */
  currentExecution: OrchestrationExecution | null;
  /* DAG图快照 */
  dagSnapshot: DAGGraphSnapshot | null;
  /* 等待执行的子任务队列 */
  pendingQueue: string[];
  /* 正在执行的子任务ID列表 */
  runningSubTasks: string[];
  /* 待用户决策的错误 */
  pendingErrors: Record<string, PendingErrorInfo>;
  /* 当前编排快照 */
  currentSnapshot: OrchestrationSnapshot | null;
  /* 待处理人工决策点 */
  humanDecisionPoints: Record<string, HumanDecisionPoint>;
  /* 编排面板是否可见 */
  isOrchestrationPanelVisible: boolean;
  /* 当前选中的任务ID */
  activeOrchestrationTaskId: string | null;

  /* 设置当前编排执行 */
  setCurrentExecution: (execution: OrchestrationExecution | null) => void;
  /* 设置DAG快照 */
  setDagSnapshot: (snapshot: DAGGraphSnapshot | null) => void;
  /* 设置等待队列 */
  setPendingQueue: (queue: string[]) => void;
  /* 设置运行中的子任务 */
  setRunningSubTasks: (ids: string[]) => void;
  /* 添加待处理错误 */
  addPendingError: (subTaskId: string, error: PendingErrorInfo) => void;
  /* 移除待处理错误 */
  removePendingError: (subTaskId: string) => void;
  /* 更新子任务执行状态 */
  updateSubTaskExecution: (subTaskId: string, updates: Partial<SubTaskExecution>) => void;
  /* 设置当前编排快照 */
  setCurrentSnapshot: (snapshot: OrchestrationSnapshot | null) => void;
  /* 恢复较新的编排快照 */
  restoreSnapshotIfNewer: (snapshot: OrchestrationSnapshot) => boolean;
  /* 创建当前编排快照 */
  createCurrentSnapshot: () => OrchestrationSnapshot | null;
  /* 创建人工决策点 */
  createHumanDecisionPoint: (
    subTaskId: string | null,
    reason: string,
  ) => HumanDecisionPoint | null;
  /* 应用人工决策点 */
  applyHumanDecisionPoint: (decisionId: string, operator: string) => void;
  /* 显示编排面板 */
  showOrchestrationPanel: (taskId: string) => void;
  /* 隐藏编排面板 */
  hideOrchestrationPanel: () => void;
  /* 清空编排状态 */
  clearOrchestration: () => void;
}

/* 编排Store */
export const useOrchestrationStore = create<OrchestrationState>((set) => ({
  currentExecution: null,
  dagSnapshot: null,
  pendingQueue: [],
  runningSubTasks: [],
  pendingErrors: {},
  currentSnapshot: null,
  humanDecisionPoints: {},
  isOrchestrationPanelVisible: false,
  activeOrchestrationTaskId: null,

  setCurrentExecution: (execution) => set({ currentExecution: execution }),
  setDagSnapshot: (snapshot) => set({ dagSnapshot: snapshot }),
  setPendingQueue: (queue) => set({ pendingQueue: queue }),
  setRunningSubTasks: (ids) => set({ runningSubTasks: ids }),
  setCurrentSnapshot: (snapshot) => set({ currentSnapshot: snapshot }),
  restoreSnapshotIfNewer: (snapshot) => {
    let restored = false;
    set((state) => {
      const currentSnapshot = state.currentSnapshot;
      if (
        currentSnapshot &&
        currentSnapshot.taskId === snapshot.taskId &&
        currentSnapshot.revision > snapshot.revision
      ) {
        return state;
      }
      restored = true;
      return {
        currentSnapshot: snapshot,
        currentExecution: snapshot.execution,
        dagSnapshot: snapshot.dag,
        pendingQueue: snapshot.pendingQueue,
        runningSubTasks: snapshot.runningSubTasks,
        pendingErrors: snapshot.pendingErrors,
      };
    });
    return restored;
  },

  addPendingError: (subTaskId, error) => set((state) => ({
    pendingErrors: { ...state.pendingErrors, [subTaskId]: error },
  })),

  removePendingError: (subTaskId) => set((state) => {
    const { [subTaskId]: _, ...rest } = state.pendingErrors;
    return { pendingErrors: rest };
  }),

  updateSubTaskExecution: (subTaskId, updates) => set((state) => {
    if (!state.currentExecution) return state;
    const existing = state.currentExecution.executions[subTaskId];
    if (!existing) return state;
    return {
      currentExecution: {
        ...state.currentExecution,
        executions: {
          ...state.currentExecution.executions,
          [subTaskId]: { ...existing, ...updates },
        },
      },
    };
  }),

  createCurrentSnapshot: () => {
    let createdSnapshot: OrchestrationSnapshot | null = null;
    set((state) => {
      if (!state.currentExecution) return state;
      const manager = getGroupChatManager();
      createdSnapshot = manager.createSnapshot({
        execution: state.currentExecution,
        dag: state.dagSnapshot,
        pendingQueue: state.pendingQueue,
        runningSubTasks: state.runningSubTasks,
        pendingErrors: state.pendingErrors,
        resumeFromNodeId:
          state.runningSubTasks[0] ?? state.pendingQueue[0] ?? null,
        lastError: null,
      });
      return { currentSnapshot: createdSnapshot };
    });
    return createdSnapshot;
  },

  createHumanDecisionPoint: (subTaskId, reason) => {
    let createdDecisionPoint: HumanDecisionPoint | null = null;
    set((state) => {
      if (!state.currentExecution) return state;
      const manager = getGroupChatManager();
      createdDecisionPoint = manager.createHumanDecisionPoint({
        roomId: state.currentExecution.roomId,
        taskId: state.currentExecution.taskId,
        subTaskId,
        reason,
        availableActions: ['retry', 'skip', 'cancel', 'revise'],
      });
      return {
        humanDecisionPoints: {
          ...state.humanDecisionPoints,
          [createdDecisionPoint.id]: createdDecisionPoint,
        },
      };
    });
    return createdDecisionPoint;
  },

  applyHumanDecisionPoint: (decisionId, operator) => set((state) => {
    const existing = state.humanDecisionPoints[decisionId];
    if (!existing || existing.appliedAt) return state;
    return {
      humanDecisionPoints: {
        ...state.humanDecisionPoints,
        [decisionId]: {
          ...existing,
          appliedAt: Date.now(),
          operator,
        },
      },
    };
  }),

  showOrchestrationPanel: (taskId) => set({
    isOrchestrationPanelVisible: true,
    activeOrchestrationTaskId: taskId,
  }),

  hideOrchestrationPanel: () => set({
    isOrchestrationPanelVisible: false,
    activeOrchestrationTaskId: null,
  }),

  clearOrchestration: () => set({
    currentExecution: null,
    dagSnapshot: null,
    pendingQueue: [],
    runningSubTasks: [],
    pendingErrors: {},
    currentSnapshot: null,
    humanDecisionPoints: {},
  }),
}));
