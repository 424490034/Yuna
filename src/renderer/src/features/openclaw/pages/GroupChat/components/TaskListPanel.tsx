/**
 * 任务列表面板组件
 * 右侧抽屉展示当前房间的任务列表
 * 支持发布任务、查看详情、状态筛选
 * 使用公共 Drawer 组件
 */
import React, { useCallback, useEffect, useRef } from 'react';
import { PlusOutlined, UnorderedListOutlined } from '@ant-design/icons';
import { Button } from 'antd';
import styled from 'styled-components';
import { Drawer } from '../../../../../components/Drawer';
import { useTaskStore } from '../stores/taskStore';
import { useTaskList } from '../../../apis';
import { TaskCard } from './TaskCard';

/* 任务列表滚动区域 */
const TaskListScroll = styled.div`
  flex: 1;
  overflow-y: auto;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 8px;

  &::-webkit-scrollbar {
    width: 4px;
  }

  &::-webkit-scrollbar-thumb {
    background: hsl(var(--border));
    border-radius: 2px;
  }
`;

/* 空状态 */
const EmptyState = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 40px 0;
  color: hsl(var(--muted-foreground));
  font-size: 0.875rem;
`;

/* Drawer内容容器 */
const DrawerContent = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
`;

/* 头部操作栏 */
const HeaderActions = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  padding-bottom: 12px;
`;

/* 组件属性 */
interface TaskListPanelProps {
  /* 当前房间ID */
  roomId: string;
  /* 是否可见 */
  visible: boolean;
  /* 关闭回调 */
  onClose: () => void;
}

/* 任务列表面板组件 */
export const TaskListPanel: React.FC<TaskListPanelProps> = ({
  roomId,
  visible,
  onClose,
}) => {
  /* Store */
  const tasks = useTaskStore((s) => s.tasks);
  const setTasks = useTaskStore((s) => s.setTasks);
  const setTotal = useTaskStore((s) => s.setTotal);
  const setLoading = useTaskStore((s) => s.setLoading);
  const setError = useTaskStore((s) => s.setError);
  const showTaskPublish = useTaskStore((s) => s.showTaskPublish);

  /* API */
  const [, loadTasksFetch] = useTaskList();

  /* 用ref保存loadTasksFetch避免useEffect无限循环 */
  const loadTasksRef = useRef(loadTasksFetch);
  loadTasksRef.current = loadTasksFetch;

  /* 加载任务列表 */
  useEffect(() => {
    if (visible && roomId) {
      setLoading(true);
      loadTasksRef
        .current({ data: { roomId, status: null, page: 1, pageSize: 50 } })
        .then((res) => {
          if (res?.data?.success && res.data.data) {
            setTasks(res.data.data.tasks);
            setTotal(res.data.data.total);
          } else {
            setError(res?.data?.error?.message ?? '加载任务列表失败');
          }
          setLoading(false);
        })
        .catch((err: Error) => {
          setError(err.message ?? '加载任务列表失败');
          setLoading(false);
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, roomId]);

  /* 发布任务 */
  const handlePublish = useCallback(() => {
    showTaskPublish();
  }, [showTaskPublish]);

  return (
    <Drawer
      title="任务列表"
      placement="right"
      width={360}
      open={visible}
      onClose={onClose}
    >
      <DrawerContent>
        <HeaderActions>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={handlePublish}
          >
            发布
          </Button>
        </HeaderActions>
        <TaskListScroll>
          {tasks.length === 0 ? (
            <EmptyState>
              <UnorderedListOutlined
                style={{ fontSize: 32, marginBottom: 8 }}
              />
              暂无任务，点击发布按钮创建
            </EmptyState>
          ) : (
            tasks.map((task) => <TaskCard key={task.id} task={task} />)
          )}
        </TaskListScroll>
      </DrawerContent>
    </Drawer>
  );
};
