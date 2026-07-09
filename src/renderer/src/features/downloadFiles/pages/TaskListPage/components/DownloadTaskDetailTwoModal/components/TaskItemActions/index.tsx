import React from 'react';
import { Button, Space, Popconfirm } from 'antd';
import {
  PlayCircleOutlined,
  PauseCircleOutlined,
  DeleteOutlined,
  ReloadOutlined,
  FolderOpenOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import { Color } from '../../../../../../../../styles/Color';
import {
  usePauseTask,
  useResumeTask,
  useRemoveTask,
  useForceRemoveTask,
} from '../../../../../../../../apis/aria2/task';
import { useMessage } from '../../../../../../../../hooks/useMessage';

interface TaskItemActionsProps {
  gid: string;
  status: string;
  onClose?: () => void;
  onOpenFolder?: () => void;
  onOpenSettings?: () => void;
}

const ActionsContainer = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 16px 0;
  border-top: 1px solid ${Color.BorderColor};
`;

const ActionGroup = styled(Space)`
  .ant-btn {
    min-width: 80px;
  }
`;

export const TaskItemActions: React.FC<TaskItemActionsProps> = ({
  gid,
  status,
  onOpenFolder,
  onOpenSettings,
}) => {
  const { success, error } = useMessage();
  const [{ loading: isPausing }, pauseTaskFetch] = usePauseTask({ gid });
  const [{ loading: isResuming }, resumeTaskFetch] = useResumeTask({ gid });
  const [{ loading: isRemoving }, removeTaskFetch] = useRemoveTask({ gid });
  const [{ loading: isForceRemoving }, forceRemoveTaskFetch] =
    useForceRemoveTask({ gid });

  const handlePause = () => {
    pauseTaskFetch({
      data: { gid },
    });
  };

  const handleResume = () => {
    resumeTaskFetch({
      data: { gid },
    });
  };

  const handleRemove = () => {
    removeTaskFetch({
      data: { gid },
    });
  };

  const handleForceRemove = () => {
    forceRemoveTaskFetch({
      data: { gid },
    });
  };

  const handleRestart = async () => {
    try {
      await pauseTaskFetch({
        data: { gid },
      });
      await resumeTaskFetch({
        data: { gid },
      });
      success('任务已重启');
    } catch {
      error('重启失败');
    }
  };

  const isActive = status === 'active';
  const isPaused = status === 'paused';
  const isCompleted = status === 'complete';
  const isError = status === 'error';

  return (
    <ActionsContainer>
      <ActionGroup>
        {/* 暂停/恢复按钮 */}
        {isActive && (
          <Button
            type="primary"
            icon={<PauseCircleOutlined />}
            onClick={handlePause}
            loading={isPausing}
          >
            暂停
          </Button>
        )}

        {isPaused && (
          <Button
            type="primary"
            icon={<PlayCircleOutlined />}
            onClick={handleResume}
            loading={isResuming}
          >
            恢复
          </Button>
        )}

        {/* 重启按钮 */}
        {(isActive || isPaused || isError) && (
          <Button
            icon={<ReloadOutlined />}
            onClick={handleRestart}
            loading={isPausing || isResuming}
          >
            重启
          </Button>
        )}

        {/* 打开文件夹按钮 */}
        {isCompleted && (
          <Button icon={<FolderOpenOutlined />} onClick={onOpenFolder}>
            打开文件夹
          </Button>
        )}

        {/* 设置按钮 */}
        <Button icon={<SettingOutlined />} onClick={onOpenSettings}>
          设置
        </Button>
      </ActionGroup>

      <ActionGroup>
        {/* 移除按钮 */}
        {(isPaused || isCompleted || isError) && (
          <Popconfirm
            title="确定要移除这个任务吗？"
            description="移除后任务将从列表中消失，但已下载的文件会保留。"
            onConfirm={handleRemove}
            okText="确定"
            cancelText="取消"
          >
            <Button danger icon={<DeleteOutlined />} loading={isRemoving}>
              移除
            </Button>
          </Popconfirm>
        )}

        {/* 强制移除按钮 */}
        {isActive && (
          <Popconfirm
            title="确定要强制移除这个任务吗？"
            description="强制移除会立即停止下载并从列表中移除任务。"
            onConfirm={handleForceRemove}
            okText="确定"
            cancelText="取消"
          >
            <Button danger icon={<DeleteOutlined />} loading={isForceRemoving}>
              强制移除
            </Button>
          </Popconfirm>
        )}
      </ActionGroup>
    </ActionsContainer>
  );
};
