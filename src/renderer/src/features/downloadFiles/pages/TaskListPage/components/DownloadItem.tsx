import React, { useCallback, useMemo, useState } from 'react';
import styled from 'styled-components';
import { Popconfirm, Progress } from 'antd';
import { DownloadItemType, DownloadItemAction } from '../types/types';
import { useMessage } from '../../../../../hooks/useMessage';
import {
  usePauseTask,
  useResumeTask,
  useRestartTask,
  useRemoveTask,
  useForcePauseTask,
  useForceRemoveTask,
} from '../../../../../apis/aria2/task';
import {
  useGetTaskFiles,
  useRemoveTaskResult,
} from '../../../../../apis/aria2/query';
import { copyText } from '../../../../../utils/copy';
import { useProjectOpenExplorer } from '../../../../../apis/basicsOrder';
import { DownloadTaskDetailTwoModal } from './DownloadTaskDetailTwoModal';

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

const FilenameContainer = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  flex: 1;
  min-width: 0;
`;

const Filename = styled.div`
  font-weight: 500;
  color: #333;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
  min-width: 0;
`;

const StatusBadge = styled.div<{ color: string }>`
  padding: 2px 8px;
  border-radius: 12px;
  font-size: 12px;
  font-weight: 500;
  color: white;
  background-color: ${(props) => props.color};
  white-space: nowrap;
`;

const ItemActions = styled.div`
  display: flex;
  margin-left: 10px;
`;

const ItemAction = styled.button`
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

  &:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }
`;

const DownloadDetails = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 13px;
  color: #666;
  flex-wrap: wrap;
  gap: 10px;
`;

const DetailItem = styled.div`
  display: flex;
  align-items: center;
  gap: 5px;
`;

const ErrorMessage = styled.div`
  color: #e74c3c;
  font-size: 12px;
  margin-top: 5px;
  padding: 5px 8px;
  background-color: #fdf2f2;
  border-radius: 4px;
  border-left: 3px solid #e74c3c;
`;

interface DownloadItemProps {
  item: DownloadItemType;
  onResetLoadTasks: () => void;
}

export const DownloadItem: React.FC<DownloadItemProps> = ({
  item,
  onResetLoadTasks,
}) => {
  const { info, success, error } = useMessage();

  const [isDetailVisible, setIsDetailVisible] = useState<boolean>(false);
  // 初始化所有任务操作hooks
  const [, pauseTask] = usePauseTask({ gid: '' });
  const [, resumeTask] = useResumeTask({ gid: '' });
  const [, restartTask] = useRestartTask({ gid: '' });
  const [, removeTask] = useRemoveTask({ gid: '' });
  const [, forcePauseTask] = useForcePauseTask({ gid: '' });
  const [, getTaskFiles] = useGetTaskFiles({ gid: '' });
  const [, openExplorer] = useProjectOpenExplorer();
  const [, forceRemoveTask] = useForceRemoveTask({ gid: '' });
  const [, removeTaskResult] = useRemoveTaskResult({ gid: '' });

  // 校验接口返回结果是否有效
  const ensureActionResult = useCallback((result: unknown) => {
    if (result === undefined || result === null) {
      throw new Error('接口未返回有效结果');
    }
  }, []);

  // 根据状态获取进度条颜色
  const getProgressColor = useCallback((status: string): string => {
    switch (status) {
      case 'downloading':
        return '#4a69bd';
      case 'completed':
        return '#27ae60';
      case 'error':
        return '#e74c3c';
      case 'paused':
        return '#95a5a6';
      default:
        return '#4a69bd';
    }
  }, []);

  // 获取任务的下载链接
  const getTaskUris = useCallback(async (): Promise<string[]> => {
    try {
      const { data: files } = await getTaskFiles({ data: { gid: item.id } });
      const uris: string[] = [];

      if (files && files.length > 0) {
        files.forEach((file) => {
          if (file.uris && file.uris.length > 0) {
            file.uris.forEach((uriInfo) => {
              if (uriInfo.uri && !uris.includes(uriInfo.uri)) {
                uris.push(uriInfo.uri);
              }
            });
          }
        });
      }

      return uris;
    } catch {
      error('获取下载链接失败');
      return [];
    }
  }, [item.id, getTaskFiles, error]);

  // 根据任务状态确定可用的操作
  const getAvailableActions = useCallback((): Array<{
    icon: string;
    action: DownloadItemAction;
    title: string;
  }> => {
    switch (item.status) {
      case 'downloading':
        return [
          { icon: '⏸', action: 'pause', title: '暂停' },
          { icon: '⏹', action: 'forcePause', title: '强制暂停' },
          { icon: '📁', action: 'openFolder', title: '打开文件夹' },
          { icon: '🔗', action: 'copyLink', title: '复制链接' },
          { icon: 'ℹ', action: 'info', title: '详情' },
        ];
      case 'waiting':
        return [
          { icon: '▶', action: 'resume', title: '开始' },
          { icon: '❌', action: 'remove', title: '删除' },
          { icon: '📁', action: 'openFolder', title: '打开文件夹' },
          { icon: '🔗', action: 'copyLink', title: '复制链接' },
          { icon: 'ℹ', action: 'info', title: '详情' },
        ];
      case 'paused':
        return [
          { icon: '▶', action: 'resume', title: '恢复' },
          { icon: '❌', action: 'remove', title: '删除' },
          { icon: '📁', action: 'openFolder', title: '打开文件夹' },
          { icon: '🔗', action: 'copyLink', title: '复制链接' },
          { icon: 'ℹ', action: 'info', title: '详情' },
        ];
      case 'completed':
        return [
          { icon: '📁', action: 'openFolder', title: '打开文件夹' },
          { icon: '❌', action: 'removeTaskResult', title: '删除' },
          { icon: '🔗', action: 'copyLink', title: '复制链接' },
          { icon: 'ℹ', action: 'info', title: '详情' },
        ];
      case 'stopped':
        return [
          { icon: '🔄', action: 'resume', title: '重试' },
          { icon: '❌', action: 'removeTaskResult', title: '强制删除' },
          { icon: '📁', action: 'openFolder', title: '打开文件夹' },
          { icon: '🔗', action: 'copyLink', title: '复制链接' },
          { icon: 'ℹ', action: 'info', title: '详情' },
        ];
      case 'error':
        return [
          { icon: '🔄', action: 'restart', title: '重新下载' },
          { icon: '❌', action: 'removeTaskResult', title: '强制删除' },
          { icon: '📁', action: 'openFolder', title: '打开文件夹' },
          { icon: '🔗', action: 'copyLink', title: '复制链接' },
          { icon: 'ℹ', action: 'info', title: '详情' },
        ];
      default:
        return [{ icon: 'ℹ', action: 'info', title: '详情' }];
    }
  }, [item.status]);

  // 处理操作点击
  const handleActionClick = useCallback(
    async (action: DownloadItemAction) => {
      try {
        switch (action) {
          case 'pause':
            ensureActionResult((await pauseTask({ data: { gid: item.id } })).data);
            success('任务已暂停');
            onResetLoadTasks();
            break;
          case 'resume':
            ensureActionResult((await resumeTask({ data: { gid: item.id } })).data);
            success('任务已恢复');
            onResetLoadTasks();
            break;
          case 'restart':
            ensureActionResult((await restartTask({ data: { gid: item.id } })).data);
            success('任务已重新开始下载');
            onResetLoadTasks();
            break;
          case 'remove':
            ensureActionResult((await removeTask({ data: { gid: item.id } })).data);
            success('任务已删除');
            onResetLoadTasks();
            break;
          case 'forcePause':
            ensureActionResult(
              (await forcePauseTask({ data: { gid: item.id } })).data,
            );
            success('任务已强制暂停');
            onResetLoadTasks();
            break;
          case 'forceRemove':
            ensureActionResult(
              (await forceRemoveTask({ data: { gid: item.id } })).data,
            );
            success('任务已删除');
            onResetLoadTasks();
            break;
          case 'removeTaskResult':
            ensureActionResult(
              (await removeTaskResult({ data: { gid: item.id } })).data,
            );
            success('任务已删除');
            onResetLoadTasks();
            break;
          case 'openFolder':
            if (item.dir) {
              await openExplorer({
                data: {
                  projectLocalPath: `${item.dir}\\`,
                  isSelect: true,
                },
              });
            }
            break;
          case 'copyLink':
            // eslint-disable-next-line no-case-declarations
            const uris = await getTaskUris();
            if (uris.length > 0) {
              const allLinks = uris.join('\n');
              copyText(allLinks);
              success(`已复制 ${uris.length} 个下载链接到剪贴板`);
            } else {
              error('未找到下载链接');
            }
            break;
          case 'info':
            setIsDetailVisible(true);
            break;
          default:
            info('功能待实现');
            break;
        }
      } catch (err) {
        error(`操作失败: ${(err as Error).message}`);
      }
    },
    [
      pauseTask,
      item.id,
      item.dir,
      success,
      onResetLoadTasks,
      resumeTask,
      restartTask,
      removeTask,
      forcePauseTask,
      forceRemoveTask,
      removeTaskResult,
      openExplorer,
      getTaskUris,
      info,
      error,
      ensureActionResult,
    ],
  );

  // 获取状态显示文本和颜色
  const getStatusDisplay = useCallback(() => {
    switch (item.status) {
      case 'downloading':
        return { text: '下载中', color: '#4a69bd' };
      case 'waiting':
        return { text: '等待中', color: '#f39c12' };
      case 'paused':
        return { text: '已暂停', color: '#95a5a6' };
      case 'stopped':
        return { text: '已停止', color: '#7f8c8d' };
      case 'completed':
        return { text: '已完成', color: '#27ae60' };
      case 'error':
        return { text: '错误', color: '#e74c3c' };
      default:
        return { text: '未知', color: '#95a5a6' };
    }
  }, [item.status]);

  const statusDisplay = useMemo(() => getStatusDisplay(), [getStatusDisplay]);

  const availableActions = useMemo(
    () => getAvailableActions(),
    [getAvailableActions],
  );

  // 是否显示错误信息
  const shouldShowError = item.status === 'error' && item.errorMessage;

  return (
    <ItemContainer>
      <ItemHeader>
        <FilenameContainer>
          <Filename title={String(item.filename || '')}>
            {String(item.filename || '')}
          </Filename>
          <StatusBadge color={statusDisplay.color}>
            {statusDisplay.text}
          </StatusBadge>
        </FilenameContainer>
        <ItemActions>
          {availableActions.map((action) => {
            const actionButton = (
              <ItemAction
                key={action.action}
                onClick={() => handleActionClick(action.action)}
                title={action.title}
              >
                {action.icon || '-'}
              </ItemAction>
            );

            if (
              action.action === 'remove' ||
              action.action === 'forceRemove' ||
              action.action === 'removeTaskResult'
            ) {
              return (
                <Popconfirm
                  key={action.action}
                  title="确定要删除这个任务吗？"
                  description="删除后任务会从列表中移除，已下载文件不会被删除。"
                  okText="确定"
                  cancelText="取消"
                  onConfirm={() => handleActionClick(action.action)}
                >
                  <ItemAction title={action.title}>{action.icon || '-'}</ItemAction>
                </Popconfirm>
              );
            }

            return actionButton;
          })}
        </ItemActions>
      </ItemHeader>
      <Progress
        percent={item.progress}
        strokeColor={getProgressColor(item.status)}
        size="small"
        style={{ marginBottom: '10px' }}
      />
      <DownloadDetails>
        <DetailItem>
          <span>
            {String(item.downloadedSize || '')} / {String(item.totalSize || '')}
          </span>
        </DetailItem>
        <DetailItem>
          <span>↓ {String(item.speed || '')}</span>
          {item.uploadSpeed && item.uploadSpeed !== '0 B/s' && (
            <span>↑ {String(item.uploadSpeed || '')}</span>
          )}
          {item.connections && (
            <span>连接: {String(item.connections || '')}</span>
          )}
        </DetailItem>
        <DetailItem>
          <span>剩余时间: {String(item.remainingTime || '')}</span>
          <span>{String(item.progress || 0)}%</span>
        </DetailItem>
      </DownloadDetails>
      {shouldShowError && (
        <ErrorMessage>
          错误 {String(item.errorCode || '')}: {String(item.errorMessage || '')}
        </ErrorMessage>
      )}
      {isDetailVisible && (
        <DownloadTaskDetailTwoModal
          open={isDetailVisible}
          gid={item.id}
          onClose={() => setIsDetailVisible(false)}
        />
      )}
    </ItemContainer>
  );
};
