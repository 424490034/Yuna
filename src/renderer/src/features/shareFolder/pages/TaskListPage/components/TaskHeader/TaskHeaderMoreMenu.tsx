import { Popover } from 'antd';
import React, { useCallback } from 'react';
import styled from 'styled-components';
import {
  TaskGlobalActionsKeys,
  TaskGlobalActionsOptions,
} from '../../../../consts/taskGlobalActions';
import { IconPack } from '../../../../../../components/Icon';
import { ApplicationMenu } from '@icon-park/react';
import { useMessage } from '../../../../../../hooks/useMessage';
import { useShareFolderStoreContext } from '../../../../providers/useShareFolderStore';
import { useShareFolderClearAllTask } from '../../../../apis/shareFolder';

const TaskTabs = styled.div`
  display: flex;
  flex-direction: column;
`;

const TaskTab = styled.div<{ active?: boolean }>`
  color: ${(props) => (props.active ? '#85ABFB' : '#fff')};
  display: flex;
  align-items: center;
  padding: 0 3px;
  cursor: pointer;
  transition: background-color 0.2s;

  &:hover {
    background-color: #e8e8e828;
  }
`;

const ActionButton = styled.button`
  width: 30px;
  height: 30px;
  border: none;
  background: transparent;
  cursor: pointer;
  margin-left: 5px;
  border-radius: 4px;
  display: flex;
  align-items: center;
  justify-content: center;

  &:hover {
    background-color: #f0f0f0;
  }
`;

type TaskHeaderMoreMenuProps = {
  isAllClose: boolean;
  isAllOpen: boolean;
};

export const TaskHeaderMoreMenu = ({ isAllClose }: TaskHeaderMoreMenuProps) => {
  const [{ loading: clearLoading }, clearAllFetch] =
    useShareFolderClearAllTask();

  const { onRefreshList } = useShareFolderStoreContext();

  const { info, confirm, success } = useMessage();

  const handleRemoveAll = useCallback(() => {
    if (!isAllClose) {
      info('请先暂停所有资源共享');
      return;
    }
    if (clearLoading) {
      info('清空任务正在执行中~~~');
      return;
    }
    confirm({
      title: '高危删除警告?',
      content: '删除后,无法恢复!',
      okText: '确定删除',
      okType: 'danger',
      zIndex: 15,
      onOk: async () => {
        await clearAllFetch();

        success('操作成功!');
        onRefreshList();
      },
    });
  }, [
    clearAllFetch,
    clearLoading,
    confirm,
    info,
    isAllClose,
    onRefreshList,
    success,
  ]);

  const handleHandoutClick = useCallback(
    (key: TaskGlobalActionsKeys) => {
      const func = {
        [TaskGlobalActionsKeys.ResetQuickFolder]: handleRemoveAll,
      };

      func?.[key]?.();
    },
    [handleRemoveAll],
  );

  return (
    <Popover
      placement="bottom"
      content={
        <TaskTabs>
          {TaskGlobalActionsOptions.map((tab) => {
            return (
              <TaskTab
                onClick={() => handleHandoutClick(tab.value)}
                key={tab.value}
              >
                {tab.label}
              </TaskTab>
            );
          })}
        </TaskTabs>
      }
      color="#222"
    >
      <ActionButton>
        <IconPack Comp={ApplicationMenu} size={24} />
      </ActionButton>
    </Popover>
  );
};
