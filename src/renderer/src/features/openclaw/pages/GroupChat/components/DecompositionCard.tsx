/**
 * 任务拆解结果卡片组件
 * 在消息流中展示Agent拆解的子任务列表
 * 支持确认执行、编辑子任务、重新拆解操作
 */
import React, { useCallback, useState } from 'react';
import { Button } from 'antd';
import styled from 'styled-components';
import { ThemeColor as WhiteColor } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import { useTaskConfirmDecomposition } from '../../../apis';
import { useTaskStore } from '../stores/taskStore';
import { useMessage } from '../../../../../hooks/useMessage';
import { TASK_PRIORITY_CONFIG, TaskStatus, TaskPriority } from '../types/task';
import type { DecomposedSubTask, DecompositionResult } from '../utils/decompositionParser';

/* 卡片容器 */
const CardWrapper = styled.div`
  margin: 8px 0;
  border-radius: 10px;
  border: 1px solid ${WhiteColor.BorderColorTwo};
  background: ${WhiteColor.White};
  overflow: hidden;
`;

/* 卡片头部 */
const CardHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  background: rgba(44, 104, 255, 0.04);
  border-bottom: 1px solid ${WhiteColor.BorderColorTwo};
`;

/* 卡片标题 */
const CardTitle = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${WhiteColor.TextPrimary};
  flex: 1;
`;

/* 拆解说明 */
const AnalysisText = styled.div`
  padding: 8px 14px;
  font-size: ${FontSize.Small};
  color: ${WhiteColor.TextSecondary};
  line-height: 1.5;
  border-bottom: 1px solid ${WhiteColor.BorderColorTwo};
`;

/* 子任务列表 */
const SubTaskList = styled.div`
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

/* 子任务行 */
const SubTaskRow = styled.div<{ $isEditing: boolean }>`
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid ${WhiteColor.BorderColorTwo};
  background: ${(p) => p.$isEditing ? 'rgba(44, 104, 255, 0.03)' : WhiteColor.White};
  transition: background 0.15s ease;
`;

/* 子任务序号 */
const SubTaskOrder = styled.span`
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  color: ${WhiteColor.Primary};
  min-width: 20px;
  text-align: center;
  padding-top: 2px;
`;

/* 子任务内容区 */
const SubTaskContent = styled.div`
  flex: 1;
  min-width: 0;
`;

/* 子任务标题 */
const SubTaskTitle = styled.div`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: ${WhiteColor.TextPrimary};
  margin-bottom: 2px;
`;

/* 子任务描述 */
const SubTaskDesc = styled.div`
  font-size: ${FontSize.XSmall};
  color: ${WhiteColor.TextSecondary};
  line-height: 1.4;
`;

/* 子任务元信息 */
const SubTaskMeta = styled.div`
  display: flex;
  gap: 8px;
  margin-top: 4px;
`;

/* 标签 */
const MetaTag = styled.span<{ $color: string }>`
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 4px;
  background: ${(p) => p.$color}12;
  color: ${(p) => p.$color};
`;

/* 操作栏 */
const ActionBar = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  border-top: 1px solid ${WhiteColor.BorderColorTwo};
  justify-content: flex-end;
`;

/* 编辑输入框 */
const EditInput = styled.input`
  width: 100%;
  padding: 4px 8px;
  border: 1px solid ${WhiteColor.Primary};
  border-radius: 4px;
  font-size: ${FontSize.Small};
  outline: none;
  margin-bottom: 4px;
`;

/* 组件属性 */
interface DecompositionCardProps {
  /* 任务ID */
  taskId: string;
  /* 拆解结果 */
  decomposition: DecompositionResult;
}

/* 编辑中的子任务 */
interface EditingSubTask extends DecomposedSubTask {
  /* 编辑中的标题 */
  editingTitle?: string;
  /* 编辑中的描述 */
  editingDesc?: string;
}

/* 任务拆解结果卡片组件 */
export const DecompositionCard: React.FC<DecompositionCardProps> = ({
  taskId,
  decomposition,
}) => {
  /* 子任务列表（可编辑） */
  const [subTasks, setSubTasks] = useState<EditingSubTask[]>(
    () => decomposition.subTasks.map((st) => ({ ...st })),
  );
  /* 编辑中的子任务索引 */
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  /* 确认加载状态 */
  const [confirmLoading, setConfirmLoading] = useState(false);

  /* API */
  const [, confirmFetch] = useTaskConfirmDecomposition();
  /* Store */
  const updateTaskInList = useTaskStore((s) => s.updateTaskInList);
  /* 消息提示 */
  const { error: showError, success: showSuccess } = useMessage();

  /* 优先级配置 */
  const getPriorityConfig = useCallback((priority: string) => {
    return TASK_PRIORITY_CONFIG[priority];
  }, []);

  /* 切换编辑 */
  const handleToggleEdit = useCallback((idx: number) => {
    setEditingIdx((prev) => prev === idx ? null : idx);
  }, []);

  /* 更新编辑中的子任务标题 */
  const handleTitleChange = useCallback((idx: number, value: string) => {
    setSubTasks((prev) => prev.map((st, i) =>
      i === idx ? { ...st, editingTitle: value } : st,
    ));
  }, []);

  /* 更新编辑中的子任务描述 */
  const handleDescChange = useCallback((idx: number, value: string) => {
    setSubTasks((prev) => prev.map((st, i) =>
      i === idx ? { ...st, editingDesc: value } : st,
    ));
  }, []);

  /* 删除子任务 */
  const handleDeleteSubTask = useCallback((idx: number) => {
    setSubTasks((prev) => prev.filter((_, i) => i !== idx));
    if (editingIdx === idx) setEditingIdx(null);
  }, [editingIdx]);

  /* 确认执行 */
  const handleConfirm = useCallback(async () => {
    setConfirmLoading(true);
    try {
      const adjustedSubTasks = subTasks.map((st, idx) => ({
        title: st.editingTitle ?? st.title,
        description: st.editingDesc ?? st.description,
        suggestedRoleId: st.assignedAgent,
        suggestedAgentId: null,
        order: idx + 1,
        priority: TaskPriority.Medium,
        estimatedDurationMs: null,
      }));
      const result = await confirmFetch({
        data: {
          taskId,
          confirmed: true,
          adjustedSubTasks,
        },
      });
      if (result?.data?.success) {
        updateTaskInList(taskId, { status: TaskStatus.Assigned });
        showSuccess('任务拆解已确认，开始执行');
      } else {
        showError(result?.data?.error?.message ?? '确认拆解失败');
      }
    } finally {
      setConfirmLoading(false);
    }
  }, [subTasks, taskId, confirmFetch, updateTaskInList, showSuccess, showError]);

  /* 拒绝拆解 */
  const handleReject = useCallback(async () => {
    setConfirmLoading(true);
    try {
      const result = await confirmFetch({
        data: { taskId, confirmed: false, adjustedSubTasks: null },
      });
      if (result?.data?.success) {
        updateTaskInList(taskId, { status: TaskStatus.Pending });
        showSuccess('已拒绝拆解，可重新发布');
      }
    } finally {
      setConfirmLoading(false);
    }
  }, [taskId, confirmFetch, updateTaskInList, showSuccess]);

  return (
    <CardWrapper>
      <CardHeader>
        <span>📋</span>
        <CardTitle>任务拆解结果</CardTitle>
        <MetaTag $color="#2c68ff">{subTasks.length} 个子任务</MetaTag>
      </CardHeader>
      {decomposition.analysis && (
        <AnalysisText>{decomposition.analysis}</AnalysisText>
      )}
      <SubTaskList>
        {subTasks.map((st, idx) => {
          const isEditing = editingIdx === idx;
          const priorityConfig = getPriorityConfig('medium');
          return (
            <SubTaskRow key={st.id} $isEditing={isEditing}>
              <SubTaskOrder>{idx + 1}</SubTaskOrder>
              <SubTaskContent>
                {isEditing ? (
                  <>
                    <EditInput
                      value={st.editingTitle ?? st.title}
                      onChange={(e) => handleTitleChange(idx, e.target.value)}
                      placeholder="子任务标题"
                    />
                    <EditInput
                      value={st.editingDesc ?? st.description}
                      onChange={(e) => handleDescChange(idx, e.target.value)}
                      placeholder="子任务描述"
                    />
                  </>
                ) : (
                  <>
                    <SubTaskTitle>{st.title}</SubTaskTitle>
                    <SubTaskDesc>{st.description}</SubTaskDesc>
                  </>
                )}
                <SubTaskMeta>
                  {st.assignedAgent && (
                    <MetaTag $color="#6366F1">👤 {st.assignedAgent}</MetaTag>
                  )}
                  {priorityConfig && (
                    <MetaTag $color={priorityConfig.color}>
                      {priorityConfig.icon} {priorityConfig.label}
                    </MetaTag>
                  )}
                  {st.canParallel && (
                    <MetaTag $color="#10B981">⚡ 可并行</MetaTag>
                  )}
                </SubTaskMeta>
              </SubTaskContent>
              <Button type="link" size="small" onClick={() => handleToggleEdit(idx)}>
                {isEditing ? '完成' : '编辑'}
              </Button>
              <Button type="link" size="small" danger onClick={() => handleDeleteSubTask(idx)}>
                删除
              </Button>
            </SubTaskRow>
          );
        })}
      </SubTaskList>
      <ActionBar>
        <Button danger onClick={handleReject} loading={confirmLoading}>
          重新拆解
        </Button>
        <Button type="primary" onClick={handleConfirm} loading={confirmLoading}>
          {confirmLoading ? '处理中...' : '确认执行'}
        </Button>
      </ActionBar>
    </CardWrapper>
  );
};
