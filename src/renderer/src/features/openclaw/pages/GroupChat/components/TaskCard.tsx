/**
 * 任务卡片组件
 * 显示任务信息和子任务进度，支持查看详情、取消操作
 */
import React, { useCallback, useMemo } from 'react';
import { Modal, Progress, Button } from 'antd';
import styled from 'styled-components';
import { ThemeColor as WhiteColor } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import { useTaskStore } from '../stores/taskStore';
import { useOrchestrationStore } from '../stores/orchestrationStore';
import { useTaskCancel } from '../../../apis';
import { useMessage } from '../../../../../hooks/useMessage';
import { TASK_STATUS_CONFIG, TASK_PRIORITY_CONFIG } from '../types/task';
import type { Task } from '../types/task';

/* 卡片容器 */
const CardWrapper = styled.div`
  display: flex;
  flex-direction: column;
  padding: 12px 16px;
  border-radius: 10px;
  border: 1px solid ${WhiteColor.BorderColorTwo};
  background: ${WhiteColor.White};
  cursor: pointer;
  transition: all 0.15s ease;

  &:hover {
    border-color: ${WhiteColor.Primary};
  }
`;

/* 卡片头部 */
const CardHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
`;

/* 状态图标 */
const StatusIcon = styled.span`
  font-size: 16px;
`;

/* 任务标题 */
const TaskTitle = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${WhiteColor.TextPrimary};
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/* 优先级标签 */
const PriorityTag = styled.span<{ $color: string }>`
  font-size: ${FontSize.XSmall};
  color: ${(p) => p.$color};
  padding: 1px 6px;
  border-radius: 4px;
  background: ${(p) => p.$color}15;
`;

/* 任务描述 */
const TaskDesc = styled.p`
  font-size: ${FontSize.Small};
  color: ${WhiteColor.TextSecondary};
  margin: 0 0 8px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/* 进度区域 */
const ProgressArea = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
`;

/* 进度文字 */
const ProgressText = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${WhiteColor.TextSecondary};
  white-space: nowrap;
`;

/* 卡片底部 */
const CardFooter = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
`;

/* 时间信息 */
const TimeInfo = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${WhiteColor.TextDesc};
`;

/* 操作按钮已移除，使用 antd Button 代替 */

/* 组件属性 */
interface TaskCardProps {
  /* 任务实体 */
  task: Task;
}

/* 格式化时间 */
function formatTime(ts: number | null): string {
  if (!ts) return '';
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${d.getMinutes().toString().padStart(2, '0')}`;
}

/* 任务卡片组件 */
export const TaskCard: React.FC<TaskCardProps> = ({ task }) => {
  /* Store */
  const showTaskDetail = useTaskStore((s) => s.showTaskDetail);
  const updateTaskInList = useTaskStore((s) => s.updateTaskInList);
  const showOrchestrationPanel = useOrchestrationStore(
    (s) => s.showOrchestrationPanel,
  );

  /* API */
  const [, cancelTaskFetch] = useTaskCancel();

  /* 消息提示 */
  const { error: showError } = useMessage();

  /* 状态配置 */
  const statusConfig = TASK_STATUS_CONFIG[task.status];
  /* 优先级配置 */
  const priorityConfig = TASK_PRIORITY_CONFIG[task.priority];

  /* 子任务完成进度 */
  const progress = useMemo(() => {
    if (task.subTasks.length === 0) return 0;
    const completed = task.subTasks.filter(
      (st) => st.status === 'completed' || st.status === 'failed',
    ).length;
    return Math.round((completed / task.subTasks.length) * 100);
  }, [task.subTasks]);

  /* 点击查看详情 */
  const handleClick = useCallback(() => {
    showTaskDetail(task.id);
  }, [task.id, showTaskDetail]);

  /* 打开任务编排面板 */
  const handleOpenOrchestration = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    showOrchestrationPanel(task.id);
  }, [task.id, showOrchestrationPanel]);

  /* 取消任务 */
  const handleCancel = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    Modal.confirm({
      title: `取消任务"${task.title}"`,
      content: '确认取消此任务？',
      okType: 'danger',
      okText: '确认取消',
      cancelText: '返回',
      onOk: async () => {
        const result = await cancelTaskFetch({ data: { taskId: task.id } });
        if (result?.data?.success) {
          updateTaskInList(task.id, { status: 'cancelled' as Task['status'] });
        } else {
          showError(result?.data?.error?.message ?? '取消任务失败');
        }
      },
    });
  }, [task.id, task.title, cancelTaskFetch, updateTaskInList, showError]);

  /* 是否可取消 */
  const canCancel = task.status !== 'completed' && task.status !== 'cancelled' && task.status !== 'failed';

  return (
    <CardWrapper onClick={handleClick}>
      <CardHeader>
        <StatusIcon>{statusConfig?.icon ?? '📋'}</StatusIcon>
        <TaskTitle>{task.title}</TaskTitle>
        {priorityConfig && (
          <PriorityTag $color={priorityConfig.color}>{priorityConfig.icon} {priorityConfig.label}</PriorityTag>
        )}
      </CardHeader>
      <TaskDesc>{task.description}</TaskDesc>
      {task.subTasks.length > 0 && (
        <ProgressArea>
          <Progress
            percent={progress}
            size="small"
            strokeColor={progress === 100 ? '#21c990' : '#2c68ff'}
            style={{ flex: 1 }}
          />
          <ProgressText>{task.subTasks.filter((st) => st.status === 'completed').length}/{task.subTasks.length}</ProgressText>
        </ProgressArea>
      )}
      <CardFooter>
        <TimeInfo>{formatTime(task.createdAt)}</TimeInfo>
        <div>
          <Button
            type="text"
            size="small"
            onClick={handleOpenOrchestration}
          >
            编排
          </Button>
          {canCancel && (
            <Button
              type="text"
              size="small"
              danger
              onClick={handleCancel}
            >
              取消
            </Button>
          )}
        </div>
      </CardFooter>
    </CardWrapper>
  );
};
