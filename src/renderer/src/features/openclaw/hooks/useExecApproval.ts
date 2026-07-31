/**
 * 执行审批 - 自定义 Hook
 * 负责订阅审批事件流、管理对话框显示状态
 */
import { useEffect, useMemo } from 'react';
import { IpcMainKey } from '../../../../../main/consts';
import type {
  ExecApprovalEvent,
  ExecApprovalRequest,
} from '../../../../../main/utils/openclaw/approval/types';
import { useExecApprovalStore } from '../stores/exec-approval';

/** 审批事件类型常量 */
const APPROVAL_EVENT_TYPES = [
  'requested',
  'resolved',
  'expired',
  'queue-updated',
] as const;

/**
 * 类型守卫：验证是否为有效的审批事件
 */
function isExecApprovalEvent(data: unknown): data is ExecApprovalEvent {
  if (typeof data !== 'object' || data === null) return false;
  const event = data as ExecApprovalEvent;
  return (
    typeof event.type === 'string' &&
    APPROVAL_EVENT_TYPES.includes(
      event.type as (typeof APPROVAL_EVENT_TYPES)[number],
    ) &&
    typeof event.timestamp === 'number' &&
    event.payload !== undefined
  );
}

/**
 * 审批事件监听 Hook
 * 订阅主进程审批事件流，自动同步到 Store
 */
export function useExecApprovalSubscription() {
  const { addRequest, removeRequest, pruneExpired } = useExecApprovalStore();

  useEffect(() => {
    /** 处理审批事件 */
    const handleApprovalEvent = (...args: unknown[]) => {
      const data = args[0];
      if (!isExecApprovalEvent(data)) {
        console.warn('[ExecApproval] 收到无效事件:', data);
        return;
      }
      switch (data.type) {
        case 'requested':
          addRequest(mapToRendererRequest(data.payload as ExecApprovalRequest));
          break;
        case 'resolved':
          removeRequest((data.payload as { id: string }).id);
          break;
        case 'expired':
          removeRequest((data.payload as ExecApprovalRequest).id);
          break;
        case 'queue-updated': {
          const requests = data.payload as ExecApprovalRequest[];
          pruneExpired();
          for (const req of requests) {
            addRequest(mapToRendererRequest(req));
          }
          break;
        }
      }
    };

    /** 订阅审批事件 */
    const unsubscribe = window.electron?.ipcRenderer.on(
      IpcMainKey.OpenClawExecApprovalEvent,
      handleApprovalEvent,
    );
    window.electron?.ipcRenderer.sendMessage(
      IpcMainKey.OpenClawExecApprovalSubscribe,
    );

    return () => {
      if (unsubscribe) {
        unsubscribe();
      }
      window.electron?.ipcRenderer.sendMessage(
        IpcMainKey.OpenClawExecApprovalUnsubscribe,
      );
    };
  }, [addRequest, removeRequest, pruneExpired]);
}

/**
 * 审批对话框控制 Hook
 * 管理对话框的打开/关闭状态（受菜单栏弹框抑制）
 */
export function useExecApprovalDialog() {
  const queue = useExecApprovalStore((state) => state.queue);
  const suppressDialog = useExecApprovalStore((state) => state.suppressDialog);

  /** 对话框是否应显示（未被菜单栏弹框抑制时） */
  const open = useMemo(
    () => !suppressDialog && queue.length > 0,
    [suppressDialog, queue],
  );

  return { open };
}

/**
 * 将主进程请求格式映射为渲染进程格式
 */
function mapToRendererRequest(
  request: ExecApprovalRequest,
): import('../types/exec-approval').ExecApprovalRequest {
  return {
    id: request.id,
    kind: request.kind,
    command: request.request.command,
    cwd: request.request.cwd,
    host: request.request.host,
    security: request.request.security,
    ask: request.request.ask,
    agentId: request.request.agentId,
    sessionKey: request.request.sessionKey,
    pluginTitle: request.pluginTitle,
    pluginDescription: request.pluginDescription,
    createdAtMs: request.createdAtMs,
    expiresAtMs: request.expiresAtMs,
  };
}
