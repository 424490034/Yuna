import { Button, Popover } from 'antd';
import React, { useCallback, useMemo } from 'react';
import styled from 'styled-components';
import {
  ShareFolderExtendJson,
  ShareFolderModel,
} from '../../../../../../../../main/utils/nodeServer/types/shareFolder/taskList';
import {
  useShareFolderEditAutoStartStatus,
  useShareFolderEditExtendJsonStatus,
  useShareFolderEditOpenFolderListenStatus,
} from '../../../../apis/shareFolder';
import { useMessage } from '../../../../../../hooks/useMessage';
import { useShareFolderStoreContext } from '../../../../providers/useShareFolderStore';
import { TaskStatusKeys } from '../../../../../../../../main/utils/nodeServer/types/shareFolder/taskStatus';
import { OperateFolderType } from '../../../../consts/operateForm/operateFolderType';

const TaskTabs = styled.div`
  display: flex;
  flex-direction: column;
`;

const TaskTab = styled.button<{ active?: boolean }>`
  color: ${(props) => (props.active ? '#85ABFB' : '#fff')};
  display: flex;
  align-items: center;
  padding: 6px 12px;
  cursor: pointer;
  transition: background-color 0.2s;

  &:hover {
    background-color: #e8e8e828;
  }
  &:disabled {
    color: #ccc;
  }
`;

interface TaskItemMoreMenuProps {
  item: ShareFolderModel;
}

export const TaskItemMoreMenu = ({ item }: TaskItemMoreMenuProps) => {
  const { onRefreshList } = useShareFolderStoreContext();

  const [, updateExtendJsonFetch] = useShareFolderEditExtendJsonStatus();

  const [{ loading: updateAutoStartLoading }, updateAutoStartFetch] =
    useShareFolderEditAutoStartStatus();

  const [{ loading: updateFolderListenLoading }, updateFolderListenFetch] =
    useShareFolderEditOpenFolderListenStatus();
  const { success } = useMessage();

  const handleAutoStartFetch = useCallback(async () => {
    await updateAutoStartFetch({
      data: {
        id: item.id,
        autoStart: item.autoStart === 0 ? 1 : 0,
      },
    });
    success('操作完成');
    onRefreshList();
  }, [item.autoStart, item.id, onRefreshList, success, updateAutoStartFetch]);

  const handleOpenFolderListen = useCallback(async () => {
    await updateFolderListenFetch({
      data: {
        id: item.id,
        openFolderListen: item.openFolderListen === 0 ? 1 : 0,
      },
    });
    success('操作完成');
    onRefreshList();
  }, [
    item.openFolderListen,
    item.id,
    onRefreshList,
    success,
    updateFolderListenFetch,
  ]);

  const exaData = useMemo((): ShareFolderExtendJson => {
    return item.extendJson ? JSON.parse(item.extendJson) : {};
  }, [item.extendJson]);

  const handleOpenUserOperate = useCallback(async () => {
    await updateExtendJsonFetch({
      data: {
        id: item.id,
        extendJson: {
          openUserOperate: exaData.openUserOperate === 1 ? 0 : 1,
        },
      },
    });
    success('操作完成');
    onRefreshList();
  }, [
    exaData.openUserOperate,
    item.id,
    onRefreshList,
    success,
    updateExtendJsonFetch,
  ]);

  const handleOpenUserClipboard = useCallback(async () => {
    await updateExtendJsonFetch({
      data: {
        id: item.id,
        extendJson: {
          openClipboard: exaData.openClipboard === 1 ? 0 : 1,
        },
      },
    });
    success('操作完成');
    onRefreshList();
  }, [
    exaData.openClipboard,
    item.id,
    onRefreshList,
    success,
    updateExtendJsonFetch,
  ]);
  return (
    <Popover
      placement="bottom"
      content={
        <TaskTabs>
          <TaskTab
            disabled={
              item.status === TaskStatusKeys.Open || updateAutoStartLoading
            }
            onClick={handleAutoStartFetch}
            style={{
              cursor:
                item.status === TaskStatusKeys.Open || updateAutoStartLoading
                  ? 'not-allowed'
                  : 'pointer',
            }}
          >
            {item.autoStart === 1 ? '关闭' : '开启'}自启动
          </TaskTab>
          {item.fileType !== OperateFolderType.File ? (
            <TaskTab
              disabled={
                item.status === TaskStatusKeys.Open || updateFolderListenLoading
              }
              onClick={handleOpenFolderListen}
              style={{
                cursor:
                  item.status === TaskStatusKeys.Open ||
                  updateFolderListenLoading
                    ? 'not-allowed'
                    : 'pointer',
              }}
            >
              {item.openFolderListen === 1 ? '关闭' : '开启'}文件强匹配
            </TaskTab>
          ) : undefined}
          {item.fileType !== OperateFolderType.File &&
          item.openFolderListen === 0 ? (
            <TaskTab
              disabled={
                item.status === TaskStatusKeys.Open || updateFolderListenLoading
              }
              onClick={handleOpenUserOperate}
              style={{
                cursor:
                  item.status === TaskStatusKeys.Open ||
                  updateFolderListenLoading
                    ? 'not-allowed'
                    : 'pointer',
              }}
            >
              {exaData.openUserOperate === 1 ? '关闭' : '开启'}支持用户上传
            </TaskTab>
          ) : undefined}
          {item.fileType !== OperateFolderType.File &&
          item.openFolderListen === 0 ? (
            <TaskTab
              disabled={
                item.status === TaskStatusKeys.Open || updateFolderListenLoading
              }
              onClick={handleOpenUserClipboard}
              style={{
                cursor:
                  item.status === TaskStatusKeys.Open ||
                  updateFolderListenLoading
                    ? 'not-allowed'
                    : 'pointer',
              }}
            >
              {exaData.openClipboard === 1 ? '关闭' : '开启'}读取剪贴板
            </TaskTab>
          ) : undefined}
        </TaskTabs>
      }
      color="#222"
    >
      <ItemAction>☰</ItemAction>
    </Popover>
  );
};

const ItemAction = styled(Button)`
  width: 28px;
  height: 28px;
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
