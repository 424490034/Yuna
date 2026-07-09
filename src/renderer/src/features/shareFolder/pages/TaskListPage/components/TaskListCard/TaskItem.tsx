import React, { useCallback } from 'react';
import styled from 'styled-components';
import { ShareFolderModel } from '../../../../../../../../main/utils/nodeServer/types/shareFolder/taskList';
import { Button, Popconfirm, Progress, Tooltip } from 'antd';
import { TaskStatusKeys } from '../../../../../../../../main/utils/nodeServer/types/shareFolder/taskStatus';
import { IconPack } from '../../../../../../components/Icon';
import { Pause, Play } from '@icon-park/react';
import { useProjectOpenExplorer } from '../../../../../../apis/basicsOrder';
import { useDebouncedCallback } from 'use-debounce';
import { OperateFolderType } from '../../../../consts/operateForm/operateFolderType';
import {
  useShareFolderDel,
  useShareFolderEditStatus,
} from '../../../../apis/shareFolder';
import { useShareFolderStoreContext } from '../../../../providers/useShareFolderStore';
import { useMessage } from '../../../../../../hooks/useMessage';
import { copyText } from '../../../../../../utils/copy';
import { TaskItemMoreMenu } from './TaskItemMoreMenu';
import { NetworkConfigPopover } from './NetworkConfigPopover';

const ItemContainer = styled.div`
  border: 1px solid #eee;
  border-radius: 8px;
  padding: 15px;
  margin-bottom: 15px;
`;

const ItemHeader = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 15px;
`;

const Filename = styled.div`
  font-weight: 500;
  color: #333;
`;

const ItemActions = styled.div`
  display: flex;
`;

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

const ProgressContainer = styled.div`
  border-radius: 4px;
  margin-bottom: 10px;
`;

const DownloadDetails = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 13px;
  color: #666;
`;

const RouterPrefixSpan = styled.span`
  color: '#2c68ff';
  cursor: pointer;
  margin-left: 8px;
`;

interface TaskItemProps {
  item: ShareFolderModel;
}

export const TaskItem: React.FC<TaskItemProps> = ({ item }) => {
  const { onRefreshList } = useShareFolderStoreContext();

  const { success } = useMessage();

  const [{ loading: delTaskLoading }, delTask] = useShareFolderDel();

  const [{ loading: updateStatusLoading }, updateStatus] =
    useShareFolderEditStatus();

  const [{ loading: openExplorerLoading }, openExplorer] =
    useProjectOpenExplorer();

  const handleDelTask = useDebouncedCallback(
    async () => {
      if (!item) {
        return;
      }
      await delTask({
        data: {
          id: item.id,
        },
      });
      onRefreshList();
    },
    300,
    {
      leading: false,
      trailing: true,
    },
  );

  const handleOpenExplorer = useDebouncedCallback(
    async () => {
      if (!item) {
        return;
      }
      await openExplorer({
        data: {
          projectLocalPath: item.sharePath,
          isSelect: item.fileType === OperateFolderType.File,
        },
      });
    },
    300,
    {
      leading: false,
      trailing: true,
    },
  );

  const handleUpdateStatus = useDebouncedCallback(
    async () => {
      if (!item) {
        return;
      }
      let status;
      if (
        item.status === TaskStatusKeys.Wait ||
        item.status === TaskStatusKeys.Stop
      ) {
        status = TaskStatusKeys.Open;
      } else {
        status = TaskStatusKeys.Stop;
      }

      await updateStatus({
        data: {
          id: item.id,
          status,
        },
      });
      onRefreshList();
    },
    300,
    {
      leading: false,
      trailing: true,
    },
  );

  const copyRoutePrefix = useCallback(() => {
    copyText(item.routePrefix);
    success('复制成功');
  }, [item.routePrefix, success]);

  return (
    <ItemContainer>
      <ItemHeader>
        <Filename>
          {item.name}-识别码:
          <RouterPrefixSpan onClick={copyRoutePrefix}>
            {item.routePrefix}
          </RouterPrefixSpan>
        </Filename>
        <ItemActions>
          {item.status === TaskStatusKeys.Open ? (
            <Tooltip title="暂停共享">
              <ItemAction
                style={{
                  position: 'relative',
                  top: 1,
                }}
                loading={updateStatusLoading}
                onClick={handleUpdateStatus}
              >
                <IconPack Comp={Pause} size={22} />
              </ItemAction>
            </Tooltip>
          ) : (
            <Tooltip title="开启共享">
              <ItemAction
                style={{
                  position: 'relative',
                  top: 1,
                }}
                loading={updateStatusLoading}
                onClick={handleUpdateStatus}
              >
                <IconPack Comp={Play} size={18} />
              </ItemAction>
            </Tooltip>
          )}
          <Popconfirm
            title="是否删除当前任务"
            description="删除后不可恢复?"
            onConfirm={handleDelTask}
            okText="删除"
            cancelText="取消"
            okType="danger"
            disabled={item.status === TaskStatusKeys.Open}
          >
            <ItemAction loading={delTaskLoading}>×</ItemAction>
          </Popconfirm>
          <ItemAction
            onClick={handleOpenExplorer}
            loading={openExplorerLoading}
          >
            📁
          </ItemAction>
          <NetworkConfigPopover item={item} />
          <TaskItemMoreMenu item={item} />
        </ItemActions>
      </ItemHeader>
      <ProgressContainer>
        <Progress
          percent={item.status === TaskStatusKeys.Open ? 100 : 0}
          status="active"
          strokeColor={{ from: '#108ee9', to: '#87d068' }}
          showInfo={false}
        />
      </ProgressContainer>
      <DownloadDetails>
        <div>{item.sharePath}</div>
        {/* <div>
          <span>↓ {item.speed}</span>
          <span style={{ margin: '0 15px' }}>
            Remaining {item.remainingTime}
          </span>
          <span>{item.progress}%</span>
        </div> */}
      </DownloadDetails>
    </ItemContainer>
  );
};
