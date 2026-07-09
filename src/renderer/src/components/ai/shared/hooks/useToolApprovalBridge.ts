// info IPC 桥接 Hook — 将渲染进程的审批决策通过 IPC 传递到主进程
// info F36 统一使用 ai:tool-approval:respond 通道

import { useCallback } from 'react';

// info 审批响应 IPC 通道名称（与主进程 aiToolApproval.ts 对齐）
const AI_TOOL_APPROVAL_RESPOND = 'ai:tool-approval:respond';

// info 审批响应函数类型
export type ToolApprovalRespondFn = (args: {
  approvalId: string;
  approved: boolean;
  reason?: string;
  updatedInput?: Record<string, unknown>;
  topicId?: string;
  anchorId?: string;
}) => Promise<{ ok: boolean; error?: string }>;

// info IPC 桥接 Hook — 返回审批响应函数
// info 调用 window.electron.ipcRenderer.invoke 发送审批决策到主进程
export function useToolApprovalBridge(): ToolApprovalRespondFn {
  const respondToApproval = useCallback(
    async (args: {
      approvalId: string;
      approved: boolean;
      reason?: string;
      updatedInput?: Record<string, unknown>;
      topicId?: string;
      anchorId?: string;
    }): Promise<{ ok: boolean; error?: string }> => {
      try {
        // info 通过 Electron IPC 调用主进程处理
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const electronAPI = (window as any).electron?.ipcRenderer;
        if (!electronAPI?.invoke) {
          console.error('[useToolApprovalBridge] Electron IPC 不可用');
          return { ok: false, error: 'IPC 不可用' };
        }

        const result = await electronAPI.invoke(AI_TOOL_APPROVAL_RESPOND, {
          approvalId: args.approvalId,
          approved: args.approved,
          reason: args.reason,
          updatedInput: args.updatedInput,
          topicId: args.topicId,
          anchorId: args.anchorId,
        });

        return result as { ok: boolean; error?: string };
      } catch (error) {
        console.error(
          '[useToolApprovalBridge] IPC 调用失败:',
          error instanceof Error ? error.message : String(error),
        );
        return {
          ok: false,
          error: error instanceof Error ? error.message : 'IPC 调用失败',
        };
      }
    },
    [],
  );

  return respondToApproval;
}
