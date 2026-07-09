/**
 * 结果汇总与交付 Store
 * Zustand状态管理，含汇总执行、架构师汇总、交付报告、验收操作
 * 参照ChatDev 2.0的角色研讨会和CrewAI的Task.context设计
 */
import { create } from 'zustand';
import type {
  SummaryPhase,
  SummaryExecution,
  ArchitectSummary,
  DeliveryReport,
  WorkflowRecord,
  WorkflowRecordNodeOutput,
} from '../types/summary';

/* 工作流归档参数 */
interface ArchiveWorkflowRecordParams {
  /* 房间ID */
  roomId: string;
  /* 任务ID */
  taskId: string;
  /* 输入描述 */
  input: string;
  /* 节点输出列表 */
  nodeOutputs: WorkflowRecordNodeOutput[];
  /* 编排ID */
  orchestrationId?: string | null;
  /* 汇总ID */
  summaryId?: string | null;
  /* 验收动作 */
  acceptanceAction?: WorkflowRecord['acceptanceAction'];
}

/* 汇总Store状态 */
interface SummaryState {
  /* 当前汇总执行记录 */
  currentSummary: SummaryExecution | null;
  /* 架构师技术汇总结果 */
  architectSummary: ArchitectSummary | null;
  /* 架构师汇总流式文本 */
  architectStreamingText: string;
  /* 最终交付报告 */
  deliveryReport: DeliveryReport | null;
  /* 产品经理报告流式文本 */
  pmStreamingText: string;
  /* 是否显示验收对话框 */
  isAcceptanceDialogVisible: boolean;
  /* 是否显示重新执行对话框 */
  isRevisionDialogVisible: boolean;
  /* 重新执行对话框关联的任务ID */
  revisionTaskId: string;
  /* 工作流归档记录列表 */
  workflowRecords: WorkflowRecord[];

  /* 设置当前汇总执行 */
  setCurrentSummary: (summary: SummaryExecution | null) => void;
  /* 设置架构师汇总结果 */
  setArchitectSummary: (summary: ArchitectSummary | null) => void;
  /* 更新架构师流式文本 */
  updateArchitectStreamingText: (text: string) => void;
  /* 设置交付报告 */
  setDeliveryReport: (report: DeliveryReport | null) => void;
  /* 更新产品经理流式文本 */
  updatePmStreamingText: (text: string) => void;
  /* 显示验收对话框 */
  showAcceptanceDialog: () => void;
  /* 隐藏验收对话框 */
  hideAcceptanceDialog: () => void;
  /* 显示重新执行对话框（传入关联的任务ID） */
  showRevisionDialog: (taskId: string) => void;
  /* 隐藏重新执行对话框 */
  hideRevisionDialog: () => void;
  /* 更新汇总阶段 */
  updateSummaryPhase: (phase: SummaryPhase) => void;
  /* 设置工作流归档记录列表 */
  setWorkflowRecords: (records: WorkflowRecord[]) => void;
  /* 更新或插入工作流归档记录 */
  upsertWorkflowRecord: (record: WorkflowRecord) => void;
  /* 归档工作流记录 */
  archiveWorkflowRecord: (params: ArchiveWorkflowRecordParams) => WorkflowRecord;
  /* 清空当前汇总 */
  clearCurrentSummary: () => void;
}

/* 汇总Store */
export const useSummaryStore = create<SummaryState>((set) => ({
  currentSummary: null,
  architectSummary: null,
  architectStreamingText: '',
  deliveryReport: null,
  pmStreamingText: '',
  isAcceptanceDialogVisible: false,
  isRevisionDialogVisible: false,
  revisionTaskId: '',
  workflowRecords: [],

  setCurrentSummary: (summary) => set({ currentSummary: summary }),
  setArchitectSummary: (summary) => set({ architectSummary: summary }),
  updateArchitectStreamingText: (text) => set({ architectStreamingText: text }),
  setDeliveryReport: (report) => set({ deliveryReport: report }),
  updatePmStreamingText: (text) => set({ pmStreamingText: text }),
  showAcceptanceDialog: () => set({ isAcceptanceDialogVisible: true }),
  hideAcceptanceDialog: () => set({ isAcceptanceDialogVisible: false }),
  /* 显示重新执行对话框，同时记录关联的任务ID */
  showRevisionDialog: (taskId) => set({ isRevisionDialogVisible: true, revisionTaskId: taskId }),
  hideRevisionDialog: () => set({ isRevisionDialogVisible: false, revisionTaskId: '' }),

  updateSummaryPhase: (phase) => set((state) => {
    if (!state.currentSummary) return state;
    return {
      currentSummary: { ...state.currentSummary, phase },
    };
  }),

  setWorkflowRecords: (records) => set({ workflowRecords: records }),

  upsertWorkflowRecord: (record) => set((state) => {
    const existing = state.workflowRecords.some((item) => item.id === record.id);
    return {
      workflowRecords: existing
        ? state.workflowRecords.map((item) => (item.id === record.id ? record : item))
        : [record, ...state.workflowRecords],
    };
  }),

  archiveWorkflowRecord: (params) => {
    const now = Date.now();
    const record: WorkflowRecord = {
      id: `workflow_record_${params.taskId}_${now}`,
      roomId: params.roomId,
      taskId: params.taskId,
      orchestrationId: params.orchestrationId ?? null,
      input: params.input,
      nodeOutputs: params.nodeOutputs,
      summaryId: params.summaryId ?? null,
      acceptanceAction: params.acceptanceAction ?? null,
      archivedAt: now,
    };
    set((state) => ({ workflowRecords: [record, ...state.workflowRecords] }));
    return record;
  },

  clearCurrentSummary: () => set({
    currentSummary: null,
    architectSummary: null,
    architectStreamingText: '',
    deliveryReport: null,
    pmStreamingText: '',
  }),
}));
