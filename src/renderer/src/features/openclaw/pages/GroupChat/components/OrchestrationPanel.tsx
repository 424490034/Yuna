/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * 编排面板组件
 * 展示任务编排执行状态、子任务列表、并发指示器
 * 参照CrewAI的Process模式和LangGraph Supervisor设计
 */
import React, { useCallback, useEffect, useRef, useMemo } from 'react';
import {
  CloseOutlined,
  PlayCircleOutlined,
  StopOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import { useOrchestrationStore } from '../stores/orchestrationStore';
import {
  useOrchestrationStart,
  useOrchestrationStatus,
  useOrchestrationCancel,
  useOrchestrationSnapshotSave,
  useOrchestrationSnapshotRestore,
} from '../../../apis';
import type {
  OrchestrationStrategy,
  SubTaskExecutionStatus,
} from '../types/orchestration';

const getSubTaskBackground = (status: SubTaskExecutionStatus): string => {
  if (status === 'running') return 'hsl(var(--primary) / 0.12)';
  if (status === 'failed') return 'hsl(var(--destructive) / 0.12)';
  if (status === 'completed') return 'hsl(var(--success) / 0.12)';
  return 'transparent';
};

const getSubTaskColor = (status: SubTaskExecutionStatus): string => {
  if (status === 'running') return 'hsl(var(--primary))';
  if (status === 'failed') return 'hsl(var(--destructive))';
  if (status === 'completed') return 'hsl(var(--success))';
  return 'hsl(var(--muted-foreground))';
};

const getStatusTagBackground = (status: SubTaskExecutionStatus): string => {
  if (status === 'running') return 'hsl(var(--primary))';
  if (status === 'failed') return 'hsl(var(--destructive))';
  if (status === 'completed') return 'hsl(var(--success))';
  return 'hsl(var(--muted-foreground))';
};

/* 面板容器 */
const PanelWrapper = styled.div<{ $visible: boolean }>`
  position: absolute;
  top: 0;
  right: 0;
  width: 360px;
  height: 100%;
  border-left: 1px solid hsl(var(--border));
  background: hsl(var(--card));
  z-index: 50;
  display: ${({ $visible }) => ($visible ? 'flex' : 'none')};
  flex-direction: column;
`;

/* 面板头部 */
const PanelHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  border-bottom: 1px solid hsl(var(--border));
`;

/* 面板标题 */
const PanelTitle = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: hsl(var(--foreground));
`;

/* 关闭按钮 */
const CloseBtn = styled(CloseOutlined)`
  font-size: 14px;
  color: hsl(var(--muted-foreground));
  cursor: pointer;
  &:hover {
    color: hsl(var(--foreground));
  }
`;

/* 控制栏 */
const ControlBar = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 16px;
  border-bottom: 1px solid hsl(var(--border));
`;

/* 策略选择器 */
const StrategySelect = styled.select`
  height: 32px;
  padding: 0 8px;
  border: 1px solid hsl(var(--border));
  border-radius: 6px;
  font-size: ${FontSize.Small};
  color: hsl(var(--foreground));
  background: hsl(var(--card));
`;

/* 启动按钮 */
const StartBtn = styled(PlayCircleOutlined)`
  font-size: 18px;
  color: hsl(var(--primary));
  cursor: pointer;
  &:hover {
    opacity: 0.8;
  }
`;

/* 取消按钮 */
const CancelBtn = styled(StopOutlined)`
  font-size: 18px;
  color: hsl(var(--destructive));
  cursor: pointer;
  &:hover {
    opacity: 0.8;
  }
`;

/* 状态栏 */
const StatusBar = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 16px;
  font-size: ${FontSize.XSmall};
  color: hsl(var(--muted-foreground));
  border-bottom: 1px solid hsl(var(--border));
`;

/* 子任务列表 */
const SubTaskList = styled.div`
  flex: 1;
  overflow-y: auto;
  padding: 8px;
`;

/* 子任务项 */
const SubTaskItem = styled.div<{ $status: SubTaskExecutionStatus }>`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px;
  border-radius: 8px;
  margin-bottom: 4px;
  background: ${({ $status }) => getSubTaskBackground($status)};
  cursor: pointer;
  &:hover {
    background: hsl(var(--muted));
  }
`;

/* 子任务标题 */
const SubTaskTitle = styled.span<{ $status: SubTaskExecutionStatus }>`
  font-size: ${FontSize.Small};
  color: ${({ $status }) => getSubTaskColor($status)};
  text-decoration: ${({ $status }) =>
    $status === 'skipped' ? 'line-through' : 'none'};
`;

/* 状态标签 */
const StatusTag = styled.span<{ $status: SubTaskExecutionStatus }>`
  font-size: ${FontSize.XSmall};
  padding: 2px 8px;
  border-radius: 4px;
  background: ${({ $status }) => getStatusTagBackground($status)};
  color: hsl(var(--primary-foreground));
`;

/* 空状态 */
const EmptyState = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 40px 0;
  color: hsl(var(--muted-foreground));
  font-size: ${FontSize.Small};
`;

/* 状态文本映射 */
const STATUS_LABEL: Record<SubTaskExecutionStatus, string> = {
  pending: '等待中',
  queued: '排队中',
  running: '执行中',
  completed: '已完成',
  failed: '已失败',
  skipped: '已跳过',
  cancelled: '已取消',
  timed_out: '已超时',
};

/* 组件属性 */
interface OrchestrationPanelProps {
  /* 当前房间ID */
  roomId: string;
  /* 是否可见 */
  visible: boolean;
  /* 关闭回调 */
  onClose: () => void;
}

/* 编排面板组件 */
export const OrchestrationPanel: React.FC<OrchestrationPanelProps> = ({
  roomId,
  visible,
  onClose,
}) => {
  /* Store */
  const currentExecution = useOrchestrationStore((s) => s.currentExecution);
  const _dagSnapshot = useOrchestrationStore((s) => s.dagSnapshot);
  const pendingQueue = useOrchestrationStore((s) => s.pendingQueue);
  const runningSubTasks = useOrchestrationStore((s) => s.runningSubTasks);
  const pendingErrors = useOrchestrationStore((s) => s.pendingErrors);
  const setCurrentExecution = useOrchestrationStore(
    (s) => s.setCurrentExecution,
  );
  const setDagSnapshot = useOrchestrationStore((s) => s.setDagSnapshot);
  const setPendingQueue = useOrchestrationStore((s) => s.setPendingQueue);
  const setRunningSubTasks = useOrchestrationStore((s) => s.setRunningSubTasks);
  const createCurrentSnapshot = useOrchestrationStore(
    (s) => s.createCurrentSnapshot,
  );
  const restoreSnapshotIfNewer = useOrchestrationStore(
    (s) => s.restoreSnapshotIfNewer,
  );
  const activeOrchestrationTaskId = useOrchestrationStore(
    (s) => s.activeOrchestrationTaskId,
  );

  /* API */
  const [, orchestrationStartFetch] = useOrchestrationStart();
  const [, orchestrationStatusFetch] = useOrchestrationStatus();
  const [, orchestrationCancelFetch] = useOrchestrationCancel();
  const [, orchestrationSnapshotSaveFetch] = useOrchestrationSnapshotSave();
  const [, orchestrationSnapshotRestoreFetch] = useOrchestrationSnapshotRestore();

  /* 策略状态 */
  const [strategy, setStrategy] = React.useState<OrchestrationStrategy>('auto');

  /* 用ref保存orchestrationStatusFetch避免useEffect无限循环 */
  const refreshRef = useRef(orchestrationStatusFetch);
  refreshRef.current = orchestrationStatusFetch;

  /* 用ref保存快照恢复函数避免useEffect无限循环 */
  const snapshotRestoreRef = useRef(orchestrationSnapshotRestoreFetch);
  snapshotRestoreRef.current = orchestrationSnapshotRestoreFetch;

  /* 用ref保存快照恢复仲裁函数避免useEffect无限循环 */
  const restoreSnapshotIfNewerRef = useRef(restoreSnapshotIfNewer);
  restoreSnapshotIfNewerRef.current = restoreSnapshotIfNewer;

  /* 用ref保存编排执行设置函数避免useEffect无限循环 */
  const setCurrentExecutionRef = useRef(setCurrentExecution);
  setCurrentExecutionRef.current = setCurrentExecution;

  /* 用ref保存DAG设置函数避免useEffect无限循环 */
  const setDagSnapshotRef = useRef(setDagSnapshot);
  setDagSnapshotRef.current = setDagSnapshot;

  /* 用ref保存等待队列设置函数避免useEffect无限循环 */
  const setPendingQueueRef = useRef(setPendingQueue);
  setPendingQueueRef.current = setPendingQueue;

  /* 用ref保存运行队列设置函数避免useEffect无限循环 */
  const setRunningSubTasksRef = useRef(setRunningSubTasks);
  setRunningSubTasksRef.current = setRunningSubTasks;

  /* 轮询编排状态 */
  useEffect(() => {
    if (visible && activeOrchestrationTaskId) {
      snapshotRestoreRef
        .current({ data: { taskId: activeOrchestrationTaskId, roomId } })
        .then((res) => {
          if (res?.data?.success && res.data.data) {
            restoreSnapshotIfNewerRef.current(res.data.data.snapshot);
            return;
          }
          refreshRef
            .current({ data: { taskId: activeOrchestrationTaskId } })
            .then((statusRes) => {
              if (statusRes?.data?.success && statusRes.data.data) {
                setCurrentExecutionRef.current(statusRes.data.data.execution);
                setDagSnapshotRef.current(statusRes.data.data.dag);
                setPendingQueueRef.current(statusRes.data.data.pendingQueue);
                setRunningSubTasksRef.current(statusRes.data.data.runningSubTasks);
              }
            });
        });
    }
  }, [visible, activeOrchestrationTaskId, roomId]);

  /* 启动编排 */
  const handleStart = useCallback(async () => {
    if (!activeOrchestrationTaskId) return;
    const result = await orchestrationStartFetch({
      data: {
        taskId: activeOrchestrationTaskId,
        roomId,
        strategy,
      },
    });
    if (result?.data?.success && result.data.data) {
      setCurrentExecution(result.data.data.execution);
      setDagSnapshot(result.data.data.dag);
      setPendingQueue(result.data.data.dag.topologicalOrder);
      setRunningSubTasks([]);
      setTimeout(() => {
        const snapshot = createCurrentSnapshot();
        if (snapshot) {
          orchestrationSnapshotSaveFetch({ data: { snapshot } });
        }
      }, 0);
    }
  }, [
    activeOrchestrationTaskId,
    roomId,
    strategy,
    orchestrationStartFetch,
    orchestrationSnapshotSaveFetch,
    setCurrentExecution,
    setDagSnapshot,
    setPendingQueue,
    setRunningSubTasks,
    createCurrentSnapshot,
  ]);

  /* 取消编排 */
  const handleCancel = useCallback(async () => {
    if (!activeOrchestrationTaskId) return;
    await orchestrationCancelFetch({
      data: { taskId: activeOrchestrationTaskId },
    });
    setCurrentExecution(null);
  }, [
    activeOrchestrationTaskId,
    orchestrationCancelFetch,
    setCurrentExecution,
  ]);

  /* 是否正在运行 */
  const isRunning = currentExecution?.overallStatus === 'running';

  /* 进度 */
  const progress = useMemo(() => {
    if (!currentExecution) return 0;
    const entries = Object.values(currentExecution.executions);
    const done = entries.filter(
      (e) => e.status === 'completed' || e.status === 'skipped',
    ).length;
    return entries.length > 0 ? Math.round((done / entries.length) * 100) : 0;
  }, [currentExecution]);

  if (!visible) return null;

  return (
    <PanelWrapper $visible={visible}>
      <PanelHeader>
        <PanelTitle>任务编排</PanelTitle>
        <CloseBtn onClick={onClose} />
      </PanelHeader>
      <ControlBar>
        <StrategySelect
          value={strategy}
          onChange={(e) => setStrategy(e.target.value as OrchestrationStrategy)}
          disabled={isRunning}
        >
          <option value="auto">自动编排</option>
          <option value="sequential">顺序执行</option>
          <option value="parallel">并行执行</option>
          <option value="manual">手动触发</option>
        </StrategySelect>
        {isRunning ? (
          <CancelBtn onClick={handleCancel} />
        ) : (
          <StartBtn onClick={handleStart} />
        )}
      </ControlBar>
      <StatusBar>
        <span>
          并发: {runningSubTasks.length}/{currentExecution?.maxConcurrency ?? 3}
        </span>
        <span>进度: {progress}%</span>
        <span>排队: {pendingQueue.length}</span>
        {Object.keys(pendingErrors).length > 0 && (
          <span style={{ color: 'hsl(var(--destructive))' }}>
            错误: {Object.keys(pendingErrors).length}
          </span>
        )}
      </StatusBar>
      <SubTaskList>
        {currentExecution ? (
          Object.values(currentExecution.executions).map((exec) => (
            <SubTaskItem key={exec.subTaskId} $status={exec.status}>
              <SubTaskTitle $status={exec.status}>
                {exec.subTaskId.slice(0, 12)}...
              </SubTaskTitle>
              <StatusTag $status={exec.status}>
                {STATUS_LABEL[exec.status]}
              </StatusTag>
            </SubTaskItem>
          ))
        ) : (
          <EmptyState>选择任务后启动编排</EmptyState>
        )}
      </SubTaskList>
    </PanelWrapper>
  );
};
