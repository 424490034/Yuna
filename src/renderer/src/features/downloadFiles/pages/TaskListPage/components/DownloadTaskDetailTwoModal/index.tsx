import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Tabs, Button, message } from 'antd';
import {
  InfoCircleOutlined,
  BarChartOutlined,
  GlobalOutlined,
  TeamOutlined,
  FileOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import { TaskGeneral } from './components/TaskGeneral';
import { TaskActivity } from './components/TaskActivity';
import { TaskTrackers } from './components/TaskTrackers';
import { TaskPeers } from './components/TaskPeers';
import { TaskFiles } from './components/TaskFiles';
import {
  useGetTaskStatus,
  useGetTaskFiles,
  useGetTaskPeers,
  useChangeTaskOptions,
} from '../../../../../../apis/aria2/query';
import { Drawer } from '../../../../../../components/Drawer';

interface DownloadTaskDetailTwoModalProps {
  open: boolean;
  gid?: string;
  onClose: () => void;
}

const StyledDrawer = styled(Drawer)`
  .ant-drawer-content-wrapper {
    min-width: 478px;
  }

  .ant-drawer-header {
    padding-top: 2rem;
    margin-bottom: 0;
  }

  .ant-drawer-body {
    position: relative;
    overflow: hidden;
    padding: 0;
  }
`;

const TaskDetailTabs = styled(Tabs)`
  height: 100%;
  display: flex;
  flex-direction: column;

  .ant-tabs-content-holder {
    padding: 16px 0;
    flex: 1;
    overflow: auto;
    min-height: 300px;
  }

  .ant-tabs-content {
    height: 100%;
  }

  .ant-tabs-tabpane {
    height: 100%;
    overflow-y: auto;
    overflow-x: hidden;
    padding: 0 16px;
  }

  .ant-tabs-tab {
    padding: 8px 16px;
  }
`;

const TaskDetailTabLabel = styled.span`
  padding: 0 0.75rem;
`;

const TaskDetailActions = styled.div`
  position: sticky;
  left: 0;
  bottom: 1rem;
  z-index: inherit;
  width: 100%;
  text-align: center;
  font-size: 0;
  padding: 0 1.25rem;
  display: flex;
  align-content: space-between;
  justify-content: space-between;

  .task-item-actions {
    display: inline-block;

    > .task-item-action {
      margin: 0 0.5rem;
    }
  }
`;

const ActionWrapper = styled.div`
  flex: 1;

  &.action-wrapper-left {
    text-align: left;
  }

  &.action-wrapper-center {
    padding: 1px 0;

    > .task-item-actions {
      margin: 0 auto;
    }
  }

  &.action-wrapper-right {
    text-align: right;
  }
`;

export const DownloadTaskDetailTwoModal: React.FC<
  DownloadTaskDetailTwoModalProps
> = ({ open, gid, onClose }) => {
  const [activeTab, setActiveTab] = useState('general');
  const [optionsChanged, setOptionsChanged] = useState(false);
  const [filesSelection, setFilesSelection] = useState('');
  const [enabledFetchPeers, setEnabledFetchPeers] = useState(false);

  // API hooks
  const [taskStatusRes, getTaskStatus] = useGetTaskStatus({ gid: gid || '' });
  const [fileRes, getTaskFiles] = useGetTaskFiles({ gid: gid || '' });
  const [peerRes, getTaskPeers] = useGetTaskPeers({ gid: gid || '' });
  const [, changeTaskOptions] = useChangeTaskOptions({ gid: gid || '', options: {} });

  // 检查是否为BT任务
  const isBT = useMemo(() => {
    return taskStatusRes?.data?.bittorrent !== undefined;
  }, [taskStatusRes]);

  // 检查是否为做种状态
  const isSeeder = useMemo(() => {
    return taskStatusRes?.data?.status === 'complete' && isBT;
  }, [taskStatusRes, isBT]);

  // 获取任务数据
  useEffect(() => {
    let statusInterval: NodeJS.Timeout | undefined;
    let peersInterval: NodeJS.Timeout | undefined;

    if (open && gid) {
      let statusErrorNotified = false;
      let peersErrorNotified = false;

      const stopStatusPolling = () => {
        if (statusInterval) clearInterval(statusInterval);
        statusInterval = undefined;
      };

      const stopPeersPolling = () => {
        if (peersInterval) clearInterval(peersInterval);
        peersInterval = undefined;
      };

      const notifyStatusStopped = () => {
        if (statusErrorNotified) return;
        statusErrorNotified = true;
        message.error('任务详情轮询已停止：接口异常，请检查 Aria2 引擎状态');
      };

      const notifyPeersStopped = () => {
        if (peersErrorNotified) return;
        peersErrorNotified = true;
        message.error('Peers 轮询已停止：接口异常，请检查 Aria2 引擎状态');
      };

      const safeGetTaskStatus = async () => {
        try {
          await getTaskStatus();
        } catch {
          stopStatusPolling();
          notifyStatusStopped();
        }
      };

      const safeGetTaskFiles = async () => {
        try {
          await getTaskFiles();
        } catch {
          stopStatusPolling();
          notifyStatusStopped();
        }
      };

      const safeGetTaskPeers = async () => {
        try {
          await getTaskPeers();
        } catch {
          stopPeersPolling();
          notifyPeersStopped();
        }
      };

      // 定期刷新任务状态
      statusInterval = setInterval(() => {
        void safeGetTaskStatus();
      }, 2000);
      void safeGetTaskStatus();
      void safeGetTaskFiles();

      // 如果是BT任务且启用了peers获取，定期获取peers信息
      if (isBT && enabledFetchPeers) {
        peersInterval = setInterval(() => {
          void safeGetTaskPeers();
        }, 1000);
        void safeGetTaskPeers();
      }
    }

    return () => {
      if (statusInterval) clearInterval(statusInterval);
      if (peersInterval) clearInterval(peersInterval);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, gid, isBT, enabledFetchPeers]);

  const handleClose = useCallback(() => {
    setEnabledFetchPeers(false);
    setOptionsChanged(false);
    setFilesSelection('');
    onClose();
  }, [onClose]);

  const handleTabChange = useCallback((key: string) => {
    setActiveTab(key);
    setOptionsChanged(false);

    // 处理标签页切换逻辑
    switch (key) {
      case 'peers':
        setEnabledFetchPeers(true);
        break;
      case 'files':
        // 重置文件选择状态
        setFilesSelection('');
            break;
      default:
        setEnabledFetchPeers(false);
        break;
    }
  }, []);

  const handleSelectionChange = useCallback((selection: string) => {
    setFilesSelection(selection);
    setOptionsChanged(true);
  }, []);

  const resetChanged = useCallback(() => {
    switch (activeTab) {
      case 'files':
        setFilesSelection('');
            break;
    }
    setOptionsChanged(false);
  }, [activeTab]);

  const saveChanged = useCallback(async () => {
    switch (activeTab) {
      case 'files':
        if (!gid) {
          message.error('任务GID不存在，无法保存文件选择');
          return;
        }
        if (!filesSelection) {
          message.warning('请至少选择一个文件');
          return;
        }
        await changeTaskOptions({
          data: {
            gid,
            options: {
              'select-file': filesSelection,
            },
          },
        });
        await getTaskFiles();
        message.success('文件选择已保存');
        break;
    }
    setOptionsChanged(false);
  }, [activeTab, filesSelection, gid, changeTaskOptions, getTaskFiles]);

  return (
    <StyledDrawer
      title={`任务详情${isSeeder ? '已做种' : ''}`}
      placement="right"
      width="61.8%"
      open={open}
      onClose={handleClose}
      destroyOnHidden
    >
      <TaskDetailTabs
        activeKey={activeTab}
        onChange={handleTabChange}
        tabPlacement="top"
        items={[
          {
            key: 'general',
            label: (
              <TaskDetailTabLabel>
                <InfoCircleOutlined />
              </TaskDetailTabLabel>
            ),
            children: taskStatusRes?.data ? (
              <TaskGeneral task={taskStatusRes.data} />
            ) : (
              <div style={{ padding: '20px', textAlign: 'center' }}>
                加载中...
              </div>
            ),
          },
          {
            key: 'activity',
            label: (
              <TaskDetailTabLabel>
                <BarChartOutlined />
              </TaskDetailTabLabel>
            ),
            children: taskStatusRes?.data ? (
              <TaskActivity task={taskStatusRes.data} />
            ) : (
              <div style={{ padding: '20px', textAlign: 'center' }}>
                加载中...
              </div>
            ),
          },
          ...(isBT
            ? [
                {
                  key: 'trackers',
                  label: (
                    <TaskDetailTabLabel>
                      <GlobalOutlined />
                    </TaskDetailTabLabel>
                  ),
                  children: taskStatusRes?.data ? (
                    <TaskTrackers task={taskStatusRes.data} />
                  ) : (
                    <div style={{ padding: '20px', textAlign: 'center' }}>
                      加载中...
                    </div>
                  ),
                },
                {
                  key: 'peers',
                  label: (
                    <TaskDetailTabLabel>
                      <TeamOutlined />
                    </TaskDetailTabLabel>
                  ),
                  children: peerRes?.data ? (
                    <TaskPeers peers={peerRes.data} />
                  ) : (
                    <div style={{ padding: '20px', textAlign: 'center' }}>
                      加载中...
                    </div>
                  ),
                },
              ]
            : []),
          {
            key: 'files',
            label: (
              <TaskDetailTabLabel>
                <FileOutlined />
              </TaskDetailTabLabel>
            ),
            children: fileRes?.data ? (
              <TaskFiles
                files={fileRes.data}
                selectedFiles={fileRes.data
                  .filter((file) => file.selected === 'true')
                  .map((file) => file.index)}
                onSelectionChange={(selectedFiles: string[]) =>
                  handleSelectionChange(selectedFiles.join(','))
                }
              />
            ) : (
              <div style={{ padding: '20px', textAlign: 'center' }}>
                加载中...
              </div>
            ),
          },
        ]}
      />

      <TaskDetailActions>
        <ActionWrapper className="action-wrapper-left">
          {optionsChanged && <Button onClick={resetChanged}>重置</Button>}
        </ActionWrapper>
        {/*
        <ActionWrapper className="action-wrapper-center">
          {gid && (
            <TaskItemActions
              gid={gid}
              status={taskStatusRes?.data?.status || ''}
            />
          )}
        </ActionWrapper> */}

        <ActionWrapper className="action-wrapper-right">
          {optionsChanged && (
            <Button type="primary" onClick={saveChanged}>
              保存
            </Button>
          )}
        </ActionWrapper>
      </TaskDetailActions>
    </StyledDrawer>
  );
};
