import React, { ReactNode, useCallback, useContext, useState } from 'react';
import { useSelector } from 'react-redux';
import { AllReducers } from '../../../reducers';
import { DefIcon } from '../../../reducers/apps';
import { VideoTabKeys } from '../consts/tabs';

type VideoTabConfigProviderProps = {
  children: ReactNode;
};

type VideoTabConfig = {
  wnapp: DefIcon;
  videoTabKey: VideoTabKeys;
  onUpdateVideoTabKey: (tabKey: VideoTabKeys) => void;
};

const InitialVideoTabConfig: VideoTabConfig = {
  wnapp: {} as DefIcon,
  videoTabKey: VideoTabKeys.Navigator,
  onUpdateVideoTabKey: () => undefined,
};

const VideoTabConfigContext = React.createContext(InitialVideoTabConfig);

export const VideoTabConfigProvider = ({
  children,
}: VideoTabConfigProviderProps) => {
  const wnapp = useSelector((state: AllReducers) => state.apps.videos);

  const [videoTabKey, setVideoTabKey] = useState<VideoTabKeys>(
    VideoTabKeys.Navigator,
  );

  const handleUpdateVideoTabKey = useCallback((tabKey: VideoTabKeys) => {
    setVideoTabKey(tabKey);
  }, []);

  return (
    <VideoTabConfigContext.Provider
      value={{
        wnapp,
        videoTabKey,
        onUpdateVideoTabKey: handleUpdateVideoTabKey,
      }}
    >
      {children}
    </VideoTabConfigContext.Provider>
  );
};

export const useVideoTabConfigContext = () => useContext(VideoTabConfigContext);
