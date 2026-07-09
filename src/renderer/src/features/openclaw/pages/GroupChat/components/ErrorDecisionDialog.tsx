/**
 * 错误决策对话框组件
 * 子任务执行失败时展示错误信息和恢复选项
 * 参照CrewAI的错误处理和AutoGen的决策机制
 */
import React, { useCallback } from 'react';
import { Modal } from 'antd';
import { ThemeColor as WhiteColor } from '../../../../../styles/Color';
import { useOrchestrationStore } from '../stores/orchestrationStore';
import {
  useOrchestrationRetry,
  useOrchestrationSkip,
  useOrchestrationCancel,
} from '../../../apis';
import type { PendingErrorInfo } from '../types/orchestration';

/* 错误类型标签映射 */
const ERROR_TYPE_LABEL: Record<PendingErrorInfo['type'], string> = {
  timeout: 'Agent响应超时',
  agent_unavailable: 'Agent不可用',
  execution_error: '执行逻辑错误',
  injection_failed: '上下文注入失败',
};

/* 组件属性 */
interface ErrorDecisionDialogProps {
  /* 当前房间ID */
  roomId: string;
}

/* 错误决策对话框组件 */
export const ErrorDecisionDialog: React.FC<ErrorDecisionDialogProps> = ({
  roomId,
}) => {
  /* Store */
  const pendingErrors = useOrchestrationStore((s) => s.pendingErrors);
  const removePendingError = useOrchestrationStore((s) => s.removePendingError);
  const updateSubTaskExecution = useOrchestrationStore(
    (s) => s.updateSubTaskExecution,
  );
  const currentExecution = useOrchestrationStore((s) => s.currentExecution);

  /* API */
  const [, orchestrationRetryFetch] = useOrchestrationRetry();
  const [, orchestrationSkipFetch] = useOrchestrationSkip();
  const [, orchestrationCancelFetch] = useOrchestrationCancel();

  /* 当前第一个错误 */
  const firstErrorKey = Object.keys(pendingErrors)[0] ?? null;
  const firstError = firstErrorKey ? pendingErrors[firstErrorKey] : null;

  /* 处理操作 */
  const handleAction = useCallback(
    async (action: 'retry' | 'skip' | 'cancel') => {
      if (!firstErrorKey || !firstError || !currentExecution) return;

      if (action === 'retry') {
        await orchestrationRetryFetch({
          data: {
            taskId: currentExecution.taskId,
            subTaskId: firstErrorKey,
            roomId,
          },
        });
        updateSubTaskExecution(firstErrorKey, {
          status: 'running',
          retryCount: 1,
        });
      } else if (action === 'skip') {
        await orchestrationSkipFetch({
          data: {
            taskId: currentExecution.taskId,
            subTaskId: firstErrorKey,
          },
        });
        updateSubTaskExecution(firstErrorKey, { status: 'skipped' });
      } else if (action === 'cancel') {
        await orchestrationCancelFetch({
          data: { taskId: currentExecution.taskId },
        });
      }

      removePendingError(firstErrorKey);
    },
    [
      firstErrorKey,
      firstError,
      currentExecution,
      roomId,
      orchestrationRetryFetch,
      orchestrationSkipFetch,
      orchestrationCancelFetch,
      removePendingError,
      updateSubTaskExecution,
    ],
  );

  /* 是否可见 */
  const visible = !!firstErrorKey && !!firstError;

  if (!visible || !firstError) return null;

  return (
    <Modal
      open={visible}
      title="子任务执行失败"
      onCancel={() => removePendingError(firstErrorKey!)}
      footer={null}
      width={440}
    >
      <div style={{ marginBottom: 16 }}>
        <p style={{ fontWeight: 500, color: WhiteColor.Error }}>
          错误类型：{ERROR_TYPE_LABEL[firstError.type]}
        </p>
        <p style={{ color: WhiteColor.TextDesc }}>{firstError.message}</p>
        {firstError.remainingRetries > 0 && (
          <p style={{ fontSize: 12, color: WhiteColor.TextDesc }}>
            剩余重试次数：{firstError.remainingRetries}
          </p>
        )}
      </div>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        {firstError.availableActions.includes('cancel') && (
          <button
            onClick={() => handleAction('cancel')}
            style={{
              padding: '4px 16px',
              borderRadius: 6,
              border: 'none',
              background: WhiteColor.Error,
              color: WhiteColor.White,
              cursor: 'pointer',
            }}
          >
            终止任务
          </button>
        )}
        {firstError.availableActions.includes('skip') && (
          <button
            onClick={() => handleAction('skip')}
            style={{
              padding: '4px 16px',
              borderRadius: 6,
              border: 'none',
              background: WhiteColor.Warning,
              color: WhiteColor.White,
              cursor: 'pointer',
            }}
          >
            跳过
          </button>
        )}
        {firstError.availableActions.includes('retry') && (
          <button
            onClick={() => handleAction('retry')}
            style={{
              padding: '4px 16px',
              borderRadius: 6,
              border: 'none',
              background: WhiteColor.Primary,
              color: WhiteColor.White,
              cursor: 'pointer',
            }}
          >
            重试
          </button>
        )}
      </div>
    </Modal>
  );
};
