// info Edge 审批策略：消费 tool_approval_request，并在 permissionMode=auto 时自动放行
// info 仅影响显式传入 capabilities 的发送（E2E 引导），普通侧栏发送保持人工审批卡
import { useCallback, useRef, useState } from 'react';
import type { SetStateAction } from 'react';
import type { YunaPanelProps } from '../../../../ai/yunaPanel/types';
import { normalizeEdgeCapabilities } from '../utils/edgeCapabilities';
import type {
  EdgePermissionMode,
  NormalizedEdgeCapabilities,
} from '../utils/edgeCapabilities';

// info 平台 yuna 壳类型
type YunaShell = NonNullable<Window['yunaShell']>;
// info 审批卡载荷
type ApprovalRequest = YunaPanelProps['toolApprovalRequest'];

// info hook 输入
export interface UseEdgeYunaApprovalParams {
  // info 注入 feature 信封的平台壳
  shell: YunaShell | undefined;
  // info 读取当前 yuna 线程 id
  readCurrentThreadId: () => string | null;
  // info 翻译函数（缺省回退键名，保证错误提示始终可见）
  t?: YunaPanelProps['t'];
}

// info hook 输出
export interface UseEdgeYunaApprovalResult {
  // info 当前审批卡
  toolApprovalRequest: ApprovalRequest;
  // info 审批 setter（订阅事件写入，自动模式在此拦截）
  setToolApprovalRequest: (action: SetStateAction<ApprovalRequest>) => void;
  // info 人工审批回写
  respondToolApproval: (approved: boolean) => Promise<void>;
  // info 归一化发送 capabilities 并记录未支持字段
  applyCapabilities: (capabilities?: Record<string, unknown>) => NormalizedEdgeCapabilities;
  // info 绑定自动审批线程（enabled=false 时清除）
  activateAutoApprove: (threadId: string, enabled: boolean) => void;
  // info 自动审批是否生效（诊断用）
  autoApproveActive: boolean;
  // info 当前发送未支持的 capabilities 字段
  unsupportedCapabilities: readonly string[];
}

// info 自动放行的权限模式
const AUTO_APPROVE_MODE: EdgePermissionMode = 'auto';

// info Edge 审批策略
export function useEdgeYunaApproval(
  params: UseEdgeYunaApprovalParams,
): UseEdgeYunaApprovalResult {
  const { shell, readCurrentThreadId, t } = params;
  // info 审批回写失败文案：缺省回退键名，保证卡片始终给出可见反馈
  const respondFailedText = t
    ? t('agent.toolApproval.respondFailed')
    : 'agent.toolApproval.respondFailed';
  // info 审批卡状态
  const [toolApprovalRequest, setToolApprovalRequestState] = useState<ApprovalRequest>(null);
  // info 审批卡状态镜像（供同步读取与函数式更新）
  const approvalRef = useRef<ApprovalRequest>(null);
  // info 自动审批线程 id（空表示人工审批）
  const autoApproveThreadIdRef = useRef<string | null>(null);
  // info 自动审批线程状态（用于触发重渲染，展示时再与当前线程比对）
  const [autoApproveThreadId, setAutoApproveThreadId] = useState<string | null>(null);
  // info 自动审批是否对当前线程生效（切换会话后不会陈旧为 true）
  const autoApproveActive =
    autoApproveThreadId !== null && autoApproveThreadId === readCurrentThreadId();
  // info 未支持 capabilities
  const [unsupportedCapabilities, setUnsupportedCapabilities] = useState<readonly string[]>([]);

  // info 审批写入：自动模式直接回写主进程，不渲染审批卡
  const setToolApprovalRequest = useCallback(
    (action: SetStateAction<ApprovalRequest>) => {
      const next = typeof action === 'function' ? action(approvalRef.current) : action;
      const autoThreadId = autoApproveThreadIdRef.current;
      if (next && autoThreadId && autoThreadId === readCurrentThreadId()) {
        approvalRef.current = null;
        setToolApprovalRequestState(null);
        // info 自动放行失败时恢复审批卡并标记错误，避免静默吞掉
        const restoreWithError = (): void => {
          const failed = { ...next, submitError: respondFailedText };
          approvalRef.current = failed;
          setToolApprovalRequestState(failed);
        };
        void shell
          ?.invoke('agent:toolApprovalRespond', {
            approvalId: next.approvalId,
            approved: true,
            scope: 'session',
          })
          .then((result) => {
            if ((result as { ok?: boolean } | null | undefined)?.ok === false) {
              restoreWithError();
            }
          })
          .catch(restoreWithError);
        return;
      }
      approvalRef.current = next;
      setToolApprovalRequestState(next);
    },
    [readCurrentThreadId, respondFailedText, shell],
  );

  // info 人工审批回写：主进程受理后按 approvalId 精确清卡
  const respondToolApproval = useCallback(
    async (approved: boolean): Promise<void> => {
      const request = approvalRef.current;
      if (!shell || !request) {
        return;
      }
      // info 回写失败保留审批卡并写入可见错误，用户可直接重试
      const markFailed = (): void => {
        const failed = { ...request, submitError: respondFailedText };
        approvalRef.current =
          approvalRef.current?.approvalId === request.approvalId ? failed : approvalRef.current;
        setToolApprovalRequestState((prev) =>
          prev && prev.approvalId === request.approvalId ? failed : prev,
        );
      };
      try {
        const result = (await shell.invoke('agent:toolApprovalRespond', {
          approvalId: request.approvalId,
          approved,
        })) as { ok?: boolean } | null | undefined;
        if (result?.ok === false) {
          markFailed();
          return;
        }
        approvalRef.current = null;
        setToolApprovalRequestState((prev) =>
          prev && prev.approvalId === request.approvalId ? null : prev,
        );
      } catch {
        markFailed();
      }
    },
    [respondFailedText, shell],
  );

  // info 归一化 capabilities：未支持字段显式上报，不静默丢弃
  const applyCapabilities = useCallback(
    (capabilities?: Record<string, unknown>): NormalizedEdgeCapabilities => {
      const normalized = normalizeEdgeCapabilities(capabilities);
      setUnsupportedCapabilities(normalized.unsupportedKeys);
      return normalized;
    },
    [],
  );

  // info 绑定/清除自动审批线程
  const activateAutoApprove = useCallback((threadId: string, enabled: boolean): void => {
    const nextThreadId = enabled ? threadId : null;
    autoApproveThreadIdRef.current = nextThreadId;
    setAutoApproveThreadId(nextThreadId);
  }, []);

  return {
    toolApprovalRequest,
    setToolApprovalRequest,
    respondToolApproval,
    applyCapabilities,
    activateAutoApprove,
    autoApproveActive,
    unsupportedCapabilities,
  };
}

// info 判断权限模式是否自动放行
export function isAutoApprovePermissionMode(mode: EdgePermissionMode | null): boolean {
  return mode === AUTO_APPROVE_MODE;
}
