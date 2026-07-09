import React, { useCallback, useMemo } from 'react';
import styled from 'styled-components';
import { TaskHeaderMoreMenu } from './TaskHeaderMoreMenu';
import { IconPack } from '../../../../../../components/Icon';
import { Pause, PlayOne, Refresh } from '@icon-park/react';
import { useShareFolderStoreContext } from '../../../../providers/useShareFolderStore';
import { useShareFolderTabConfigContext } from '../../../../providers/useShareFolderTabConfig';
import { useWindowDrag } from '../../../../../../hooks/useWindowDrag';
import { TaskStatusKeys } from '../../../../../../../../main/utils/nodeServer/types/shareFolder/taskStatus';
import {
  useShareFolderStartAllTask,
  useShareFolderStopAllTask,
} from '../../../../apis/shareFolder';
import { Button } from 'antd';

type TaskHeaderProps = {
  title: string;
  isActions?: boolean;
};
export const TaskHeader = ({ title, isActions = false }: TaskHeaderProps) => {
  const [{ loading: stopLoading }, stopAllFetch] = useShareFolderStopAllTask();
  const [{ loading: startLoading }, startAllFetch] =
    useShareFolderStartAllTask();

  const { wnapp: shareApp } = useShareFolderTabConfigContext();

  const { onRefreshList, taskData } = useShareFolderStoreContext();

  const [, { toolDrag }] = useWindowDrag({
    containerId: shareApp.icon + 'App',
    windowApp: shareApp,
  });

  const isAllOpen = useMemo(() => {
    if (!taskData) {
      return true;
    }
    return (
      taskData.list.filter((item) => item.status === TaskStatusKeys.Open)
        .length === taskData.total
    );
  }, [taskData]);

  const isAllClose = useMemo(() => {
    if (!taskData) {
      return true;
    }

    return (
      taskData.list.filter(
        (item) =>
          item.status === TaskStatusKeys.Stop ||
          item.status === TaskStatusKeys.Wait,
      ).length === taskData.total
    );
  }, [taskData]);

  const handleStopAll = useCallback(async () => {
    await stopAllFetch();
    onRefreshList();
  }, [onRefreshList, stopAllFetch]);

  const handleStartAll = useCallback(async () => {
    await startAllFetch();
    onRefreshList();
  }, [onRefreshList, startAllFetch]);
  return (
    <HeaderContainer onMouseDown={toolDrag}>
      <Title>{title}</Title>
      {isActions && (
        <Actions
          onMouseDown={(e) => {
            e.stopPropagation();
            e.preventDefault();
          }}
          onClick={(e) => {
            e.stopPropagation();
            e.preventDefault();
          }}
        >
          <ActionButton
            loading={stopLoading}
            onClick={handleStopAll}
            title="暂停所有文件共享"
            disabled={isAllClose}
          >
            <IconPack Comp={Pause} size={24} />
          </ActionButton>
          <ActionButton title="重新加载列表" onClick={onRefreshList}>
            <IconPack Comp={Refresh} size={20} />
          </ActionButton>
          <ActionButton
            loading={startLoading}
            onClick={handleStartAll}
            title="开启全部文件共享"
            disabled={isAllOpen}
          >
            <IconPack Comp={PlayOne} size={22} theme="filled" />
          </ActionButton>
          <TaskHeaderMoreMenu isAllOpen={isAllOpen} isAllClose={isAllClose} />
        </Actions>
      )}
    </HeaderContainer>
  );
};

const HeaderContainer = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 15px 20px;
  border-bottom: 1px solid #eee;
`;

const Title = styled.div`
  font-size: 18px;
  font-weight: 600;
  flex: 1;
`;

const Actions = styled.div`
  display: flex;
`;

const ActionButton = styled(Button)`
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
