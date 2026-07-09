import React, {
  useContext,
  ReactNode,
  useState,
  useCallback,
  useEffect,
} from 'react';
import { useSelector } from 'react-redux';
import { AllReducers } from '../../../reducers';
import { getUUid } from '../../../utils/uuid';

type VideoStatConfigProviderProps = {
  children: ReactNode;
};

export type VideoItem = {
  id: string;
  path: string; // info 视频路径
  name: string; // info 视频名称
  playerTime?: number; // info 播放时长
};

type UseVideoStatConfig = {
  videoData?: VideoItem;
  videoList: VideoItem[];
  onStartPlayer: (videoData: VideoItem) => void;
  onCheckoutVideoList: (videoList: VideoItem[]) => void;
};

const InitialUseVideoStatConfig: UseVideoStatConfig = {
  videoData: {} as VideoItem, // info 正常进行播放的视频地址
  videoList: [], // info 当前播放列表
  onStartPlayer: () => undefined, // info 切换播放视频
  onCheckoutVideoList: () => undefined, // info 切换当前播放列表
};

const UseVideoStatConfigContext = React.createContext(
  InitialUseVideoStatConfig
);

export const VideoStatConfigProvider = ({
  children,
}: VideoStatConfigProviderProps) => {
  const wnapp = useSelector((state: AllReducers) => state.apps.players ?? {});

  const [videoData, setVideoData] = useState<VideoItem>();

  const [videoList, setVideoList] = useState<VideoItem[]>([]);

  const handleStartPlayer = useCallback((videoData?: VideoItem) => {
    if (videoData) {
      setVideoData(videoData);
    } else {
      setVideoData(undefined);
    }
  }, []);

  useEffect(() => {
    if (wnapp.params) {
      handleStartPlayer({
        id: getUUid(),
        path: wnapp.params.videoPath as string,
        name: wnapp.params.name as string,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wnapp, wnapp.size, wnapp?.params]);

  const handleCheckoutVideoList = useCallback((videoList: VideoItem[]) => {
    setVideoList(videoList);
  }, []);

  return (
    <UseVideoStatConfigContext.Provider
      value={{
        videoData,
        videoList,
        onStartPlayer: handleStartPlayer,
        onCheckoutVideoList: handleCheckoutVideoList,
      }}
    >
      {children}
    </UseVideoStatConfigContext.Provider>
  );
};

export const useVideoStatConfigContext = () =>
  useContext(UseVideoStatConfigContext);
