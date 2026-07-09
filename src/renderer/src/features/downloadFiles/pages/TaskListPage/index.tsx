import React, { useState, useEffect, useCallback, useRef } from 'react';
import styled from 'styled-components';
import { message } from 'antd';
import { ContentHeader } from './components/ContentHeader';
import { DownloadItem } from './components/DownloadItem';
import { SpeedMeter } from './components/SpeedMeter';
import { DownloadItemType } from './types/types';
import { useDownloadFilesTabConfigContext } from '../../providers/useDownloadFilesTabConfig';
import { DownloadFilesDict } from '../../consts/tabs';
import { Empty } from '../../../../components/Empty';
import {
  useGetActiveTaskList,
  useGetWaitingTaskList,
  useGetStoppedTaskList,
} from '../../../../apis/aria2/query';
import type { TaskInfo } from '../../../../apis/aria2/query';

const infoKeys = [
  'status',
  'totalLength',
  'completedLength',
  'downloadSpeed',
  'connections',
  'dir',
  'files',
  'bittorrent',
  'numPieces',
  'pieceLength',
  'uploadSpeed',
  'uploadLength',
  'numSeeders',
  'seeder',
  'errorCode',
  'errorMessage',
  'followedBy',
  'following',
  'belongsTo',
  'gid',
];

export const TaskListPage: React.FC = () => {
  const { downloadFilesTabKey } = useDownloadFilesTabConfigContext();
  const [downloadItems, setDownloadItems] = useState<DownloadItemType[]>([]);
  const [totalSpeed, setTotalSpeed] = useState<string>('0 MB/s');
  const intervalRef = useRef<NodeJS.Timeout | null>(null);

  // 获取任务列表的 hooks
  const [, getActiveTasks] = useGetActiveTaskList({
    keys: infoKeys,
  });
  const [, getWaitingTasks] = useGetWaitingTaskList({
    keys: infoKeys,
  });
  const [, getStoppedTasks] = useGetStoppedTaskList({
    keys: infoKeys,
  });

  // 转换任务状态到 UI 格式
  const convertTaskToUIFormat = useCallback(
    (task: TaskInfo): DownloadItemType => {
      const totalBytes = parseInt(task.totalLength) || 0;
      const completedBytes = parseInt(task.completedLength) || 0;
      const progress =
        totalBytes > 0 ? Math.round((completedBytes / totalBytes) * 100) : 0;

      const formatBytes = (bytes: number): string => {
        if (bytes === 0) return '0 MB';
        const k = 1024;
        const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
      };

      const formatSpeed = (bytesPerSecond: string): string => {
        const bps = parseInt(bytesPerSecond) || 0;
        return formatBytes(bps) + '/s';
      };

      const getRemainingTime = (
        totalBytes: number,
        completedBytes: number,
        speedBps: number,
      ): string => {
        if (speedBps === 0 || totalBytes === 0) return '未知';
        const remainingBytes = totalBytes - completedBytes;
        if (remainingBytes <= 0) return '已完成';
        const remainingSeconds = Math.ceil(remainingBytes / speedBps);
        if (remainingSeconds < 60) return `${remainingSeconds}秒`;
        const minutes = Math.floor(remainingSeconds / 60);
        const seconds = remainingSeconds % 60;
        if (minutes < 60) return `${minutes}分${seconds}秒`;
        const hours = Math.floor(minutes / 60);
        const remainingMinutes = minutes % 60;
        return `${hours}小时${remainingMinutes}分`;
      };

      // 提取文件名
      const getFilename = (): string => {
        // 优先使用BT种子信息中的名称
        if (task.bittorrent?.info?.name) {
          return String(task.bittorrent.info.name);
        }

        // 从文件列表中提取第一个文件的文件名
        if (task.files && task.files.length > 0) {
          const firstFile = task.files[0];
          if (firstFile.path) {
            // 提取文件名（去掉路径）
            const pathParts = String(firstFile.path).split(/[/\\]/);
            return pathParts[pathParts.length - 1] || String(firstFile.path);
          }
        }

        // 如果都没有，使用GID作为默认名称
        return `任务 ${String(task.gid || '')}`;
      };

      const speedBps = parseInt(task.downloadSpeed) || 0;
      const statusMap: Record<
        string,
        'downloading' | 'waiting' | 'stopped' | 'paused' | 'error' | 'completed'
      > = {
        active: 'downloading',
        waiting: 'waiting',
        paused: 'paused',
        error: 'error',
        complete: 'completed',
        removed: 'stopped',
      };

      // 获取状态，如果有错误信息则显示为错误状态
      const getStatus = ():
        | 'downloading'
        | 'waiting'
        | 'stopped'
        | 'paused'
        | 'error'
        | 'completed' => {
        if (task.errorCode && task.errorCode !== '0') {
          return 'error';
        }
        return statusMap[task.status] || 'stopped';
      };

      return {
        id: String(task.gid || ''),
        filename: getFilename(),
        progress,
        totalSize: formatBytes(totalBytes),
        downloadedSize: formatBytes(completedBytes),
        speed: formatSpeed(task.downloadSpeed || '0'),
        remainingTime: getRemainingTime(totalBytes, completedBytes, speedBps),
        status: getStatus(),
        // 添加额外信息用于错误显示
        errorMessage:
          typeof task.errorMessage === 'string'
            ? task.errorMessage
            : String(task.errorMessage || ''),
        errorCode:
          typeof task.errorCode === 'string'
            ? task.errorCode
            : String(task.errorCode || ''),
        connections: String(task.connections || ''),
        uploadSpeed: formatSpeed(task.uploadSpeed || '0'),
        dir: String(task.dir || ''),
      };
    },
    [],
  );

  // 加载任务数据
  const loadTasks = useCallback(async () => {
    try {
      let allTasks: TaskInfo[] = [];

      const [
        { data: activeTasksList },
        { data: waitingTasksList },
        { data: stoppedTasksList },
      ] = await Promise.all([
        getActiveTasks(),
        getWaitingTasks(),
        getStoppedTasks(),
      ]);

      allTasks = [
        ...allTasks,
        ...(activeTasksList ?? []),
        ...(waitingTasksList ?? []),
        ...(stoppedTasksList ?? []),
      ];

      const uiItems = allTasks.map((task) => convertTaskToUIFormat(task));
      setDownloadItems(uiItems);

      const totalSpeedBps = allTasks.reduce((sum, task) => {
        return sum + (parseInt(task.downloadSpeed) || 0);
      }, 0);
      setTotalSpeed(formatBytes(totalSpeedBps) + '/s');
    } catch {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      message.error('任务列表轮询已停止：接口异常，请检查 Aria2 引擎状态');
    }
  }, [convertTaskToUIFormat, getActiveTasks, getStoppedTasks, getWaitingTasks]);

  // 格式化字节数
  const formatBytes = (bytes: number): string => {
    if (bytes === 0) return '0 MB';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  };

  const handleResetLoadTasks = useCallback(() => {
    if (intervalRef.current) clearInterval(intervalRef.current);
    loadTasks();
    intervalRef.current = setInterval(loadTasks, 2000);
  }, [loadTasks]);

  // 初始加载和定时刷新
  useEffect(() => {
    loadTasks();
    intervalRef.current = setInterval(loadTasks, 2000);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Wrapper>
      <ContentHeader title={DownloadFilesDict[downloadFilesTabKey]} />
      <DownloadItems>
        {downloadItems && downloadItems.length > 0 ? (
          downloadItems.map((item) => (
            <DownloadItem
              key={item.id}
              onResetLoadTasks={handleResetLoadTasks}
              item={item}
            />
          ))
        ) : (
          <EmptyWrapper>
            <Empty title="暂无下载任务" desc="您还没有添加任何下载任务" />
          </EmptyWrapper>
        )}
      </DownloadItems>
      <SpeedMeter speed={totalSpeed} />
    </Wrapper>
  );
};

const Wrapper = styled.div`
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
`;

const DownloadItems = styled.div`
  flex-grow: 1;
  padding: 20px;
  overflow-y: auto;
`;

const EmptyWrapper = styled.div`
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
`;
