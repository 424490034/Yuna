/**
 * 执行审批 - 状态管理 Store
 */
import { create } from 'zustand';
import { invokeIpc } from '../lib/api-client';
import { IpcMainKey } from '../../../../../main/consts';
import type {
  ExecApprovalState,
  ExecApprovalRequest,
  ApprovalDecision,
} from '../types/exec-approval';

/**
 * 清理过期请求
 */
function pruneExpiredRequests(
  queue: ExecApprovalRequest[],
): ExecApprovalRequest[] {
  const now = Date.now();
  return queue.filter((item) => item.expiresAtMs > now);
}

export const useExecApprovalStore = create<ExecApprovalState>((set, get) => ({
  queue: [],
  isProcessing: false,
  error: null,
  suppressDialog: false,

  /**
   * 添加审批请求到队列
   */
  addRequest: (request: ExecApprovalRequest) => {
    set((state) => {
      const pruned = pruneExpiredRequests(state.queue);
      const exists = pruned.find((item) => item.id === request.id);
      if (exists) return { queue: pruned };
      return { queue: [request, ...pruned] };
    });
  },

  /**
   * 从队列移除审批请求
   */
  removeRequest: (id: string) => {
    set((state) => ({
      queue: pruneExpiredRequests(state.queue.filter((item) => item.id !== id)),
      error: null,
    }));
  },

  /**
   * 清理过期请求
   */
  pruneExpired: () => {
    set((state) => ({
      queue: pruneExpiredRequests(state.queue),
    }));
  },

  /**
   * 处理审批决策
   * 由调用方（UI组件）负责 isProcessing 状态管理，此处不重复守卫
   */
  handleDecision: async (id: string, decision: ApprovalDecision) => {
    set({ error: null });

    try {
      await invokeIpc(IpcMainKey.OpenClawExecApprovalResolve, id, decision);
      get().removeRequest(id);
    } catch (error) {
      set({ error: String(error) });
    }
  },

  /**
   * 设置处理状态
   */
  setProcessing: (isProcessing: boolean) => {
    set({ isProcessing });
  },

  /**
   * 设置错误信息
   */
  setError: (error: string | null) => {
    set({ error });
  },

  /**
   * 清空队列
   */
  clearQueue: () => {
    set({ queue: [], error: null });
  },

  /**
   * 设置是否抑制全局弹框（菜单栏弹框优先）
   */
  setSuppressDialog: (suppress: boolean) => {
    set({ suppressDialog: suppress });
  },
}));
