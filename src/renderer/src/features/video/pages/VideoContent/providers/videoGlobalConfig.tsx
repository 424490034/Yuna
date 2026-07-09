import React, { useContext, ReactNode, useState, useCallback } from 'react';
import { useDebouncedCallback } from 'use-debounce';
import { DarkColor, WhiteColor } from '../../../../../styles/Color';
import { useGetVideoTaskList } from '../../../apis/videoTask';
import {
  VideoTask,
  VideoTaskConfig,
} from '../../../../../../../main/utils/nodeServer/types/video';
import { useGetVideoTaskConfig } from '../../../apis/videoConfig';
import { VideoFilterStatus } from '../consts/filterVideo';

type GlobalConfigProviderProps = {
  children: ReactNode;
};

export type ThemeColor = typeof DarkColor | typeof WhiteColor;

type VideoGlobalConfigConfig = {
  // info 列表数据
  taskList: VideoTask[];
  taskTotal: number;
  onRefreshTaskList: () => void;
  // info 配置数据
  taskConfig?: VideoTaskConfig;
  onRefreshTaskConfig: () => void;
  // info 数据筛选
  filterStatus: VideoFilterStatus;
  onUpdateFilterStatus: (status: VideoFilterStatus) => void;
};

const InitialVideoGlobalConfigConfig: VideoGlobalConfigConfig = {
  taskList: [],
  taskTotal: 0,
  onRefreshTaskList: () => null,
  onRefreshTaskConfig: () => null,
  filterStatus: VideoFilterStatus.Wait,
  onUpdateFilterStatus: () => null,
  taskConfig: {} as VideoTaskConfig,
};

const VideoGlobalConfigConfigContext = React.createContext(
  InitialVideoGlobalConfigConfig,
);

export const VideoGlobalConfigProvider = ({
  children,
}: GlobalConfigProviderProps) => {
  const [filterStatus, setFilterStatus] = useState<VideoFilterStatus>(
    VideoFilterStatus.Wait,
  );

  const [{ data: taskConfig }, refreshTaskConfig] = useGetVideoTaskConfig();

  const [{ data: taskData }, onRefreshTaskList] = useGetVideoTaskList(
    VideoFilterStatus.Wait,
  );

  const handleRefreshTaskConfig = useDebouncedCallback(refreshTaskConfig, 300, {
    leading: false,
    trailing: true,
  });

  const handleRefreshTaskList = useDebouncedCallback(onRefreshTaskList, 300, {
    leading: false,
    trailing: true,
  });

  const handleUpdateFilterStatus = useCallback(
    async (status: VideoFilterStatus = VideoFilterStatus.Wait) => {
      setFilterStatus(status);

      await handleRefreshTaskList({
        data: {
          status,
        },
      });

      handleRefreshTaskConfig();
    },
    [handleRefreshTaskConfig, handleRefreshTaskList],
  );

  return (
    <VideoGlobalConfigConfigContext.Provider
      value={{
        taskList: taskData?.list || [],
        taskTotal: taskData?.total || 0,
        onRefreshTaskList: handleRefreshTaskList,
        filterStatus,
        onUpdateFilterStatus: handleUpdateFilterStatus,
        taskConfig: taskConfig,
        onRefreshTaskConfig: handleRefreshTaskConfig,
      }}
    >
      {children}
    </VideoGlobalConfigConfigContext.Provider>
  );
};

export const useVideoGlobalConfigContext = () =>
  useContext(VideoGlobalConfigConfigContext);
