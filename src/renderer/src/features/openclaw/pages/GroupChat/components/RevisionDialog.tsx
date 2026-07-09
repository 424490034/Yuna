/**
 * 重新执行对话框组件
 * 用户输入修改意见，选择重新执行策略
 * 参照CrewAI的Task重试和AutoGen的决策机制
 */
import React, { useCallback, useState } from 'react';
import { Modal, Input, Select } from 'antd';
import { useSummaryStore } from '../stores/summaryStore';
import { useSummaryRevision } from '../../../apis';
import type { RevisionStrategy } from '../types/summary';

/* 重新执行策略选项 */
const STRATEGY_OPTIONS = [
  { value: 'affected_only', label: '仅受影响的子任务' },
  { value: 'all_downstream', label: '受影响及下游子任务' },
  { value: 'all', label: '全部重新执行' },
];

/* 组件属性 */
interface RevisionDialogProps {
  /* 任务ID */
  taskId: string;
  /* 房间ID */
  roomId: string;
}

/* 重新执行对话框组件 */
export const RevisionDialog: React.FC<RevisionDialogProps> = ({
  taskId,
  roomId,
}) => {
  /* Store */
  const isRevisionDialogVisible = useSummaryStore((s) => s.isRevisionDialogVisible);
  const hideRevisionDialog = useSummaryStore((s) => s.hideRevisionDialog);
  const updateSummaryPhase = useSummaryStore((s) => s.updateSummaryPhase);

  /* API */
  const [, summaryRevisionFetch] = useSummaryRevision();

  /* 表单状态 */
  const [feedback, setFeedback] = useState('');
  const [strategy, setStrategy] = useState<RevisionStrategy>('affected_only');

  /* 提交修改意见 */
  const handleSubmit = useCallback(async () => {
    if (!feedback.trim()) return;
    const result = await summaryRevisionFetch({
      data: {
        taskId,
        feedback: feedback.trim(),
        affectedSubTaskIds: [],
        revisionStrategy: strategy,
        roomId,
      },
    });
    if (result?.data?.success) {
      updateSummaryPhase('revision_requested');
      hideRevisionDialog();
      setFeedback('');
    }
  }, [taskId, roomId, feedback, strategy, summaryRevisionFetch, updateSummaryPhase, hideRevisionDialog]);

  /* 取消 */
  const handleCancel = useCallback(() => {
    hideRevisionDialog();
    setFeedback('');
  }, [hideRevisionDialog]);

  return (
    <Modal
      open={isRevisionDialogVisible}
      title="请求重新执行"
      onCancel={handleCancel}
      onOk={handleSubmit}
      okText="提交"
      cancelText="取消"
      okButtonProps={{ disabled: !feedback.trim() }}
      width={480}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div>
          <div style={{ marginBottom: 8, fontSize: 14 }}>修改意见</div>
          <Input.TextArea
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            placeholder="请描述你对结果的修改意见..."
            rows={4}
          />
        </div>
        <div>
          <div style={{ marginBottom: 8, fontSize: 14 }}>重新执行策略</div>
          <Select
            value={strategy}
            onChange={(val) => setStrategy(val as RevisionStrategy)}
            options={STRATEGY_OPTIONS}
            style={{ width: '100%' }}
          />
        </div>
      </div>
    </Modal>
  );
};
