/**
 * ToolApprovalContext — F36 工具调用审批状态管理。
 *
 * 移除 resolver 模式，改为纯函数式 Context：
 * - Context 仅管理 pendingApprovals 列表状态
 * - 审批响应通过 IPC 桥接（useToolApprovalBridge）实现
 * - 对齐 cherry-studio ToolApprovalProvider 的核心模式
 */

import { createContext, useContext, useState, useMemo, useCallback } from 'react';
import type { ReactNode } from 'react';
import type { ToolApprovalRequest } from '../types/approval';

// info 重新导出供 barrel export 使用
export type { ToolApprovalRequest };

// info 工具审批上下文值
export interface ToolApprovalContextValue {
  // info 待审批列表
  pendingApprovals: ToolApprovalRequest[];
  // info 添加待审批项
  addPendingApproval: (request: ToolApprovalRequest) => void;
  // info 移除待审批项（审批完成后调用）
  removePendingApproval: (approvalId: string) => void;
  // info 是否有待审批项
  hasPendingApprovals: boolean;
}

// info 工具审批 Context
const ToolApprovalReactContext = createContext<ToolApprovalContextValue | null>(null);

// info 工具审批 Provider Props
interface ToolApprovalProviderProps {
  children: ReactNode;
}

/**
 * ToolApprovalProvider — F36 工具审批状态管理。
 * 纯状态管理，不含 resolver。审批响应通过 useToolApprovalBridge IPC 桥接。
 */
export function ToolApprovalProvider({ children }: ToolApprovalProviderProps): JSX.Element {
  // info 待审批列表状态
  const [pendingApprovals, setPendingApprovals] = useState<ToolApprovalRequest[]>([]);

  // info 添加待审批项
  const addPendingApproval = useCallback((request: ToolApprovalRequest) => {
    setPendingApprovals((prev) => [...prev, request]);
  }, []);

  // info 移除待审批项（审批完成后调用）
  const removePendingApproval = useCallback((approvalId: string) => {
    setPendingApprovals((prev) => prev.filter((r) => r.approvalId !== approvalId));
  }, []);

  // info 是否有待审批项
  const hasPendingApprovals = pendingApprovals.length > 0;

  // info 上下文值（稳定引用）
  const value = useMemo<ToolApprovalContextValue>(
    () => ({
      pendingApprovals,
      addPendingApproval,
      removePendingApproval,
      hasPendingApprovals,
    }),
    [pendingApprovals, addPendingApproval, removePendingApproval, hasPendingApprovals],
  );

  return (
    <ToolApprovalReactContext.Provider value={value}>
      {children}
    </ToolApprovalReactContext.Provider>
  );
}

/**
 * useToolApproval — 获取工具审批上下文。
 *
 * 在 ToolApprovalProvider 外部调用返回 null。
 */
export function useToolApproval(): ToolApprovalContextValue | null {
  return useContext(ToolApprovalReactContext);
}
