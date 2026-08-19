import React, { useContext, ReactNode, useCallback, useEffect } from 'react';
import { DarkColor, WhiteColor } from '../styles/Color';
import { useQueryVolumeStatus } from '../apis/loudness';
import { useDispatch } from 'react-redux';

type GlobalConfigProviderProps = {
  children: ReactNode;
};

export type ThemeColor = typeof DarkColor | typeof WhiteColor;

type GlobalConfigConfig = {
  volume: number;
  isMute: boolean;
  refreshVolume: (needUpdateMuteIcon?: boolean) => void;
};

const InitialGlobalConfigConfig: GlobalConfigConfig = {
  volume: 0,
  isMute: false,
  refreshVolume: () => undefined,
};

const GlobalConfigConfigContext = React.createContext(
  InitialGlobalConfigConfig
);

export const GlobalConfigProvider = ({
  children,
}: GlobalConfigProviderProps) => {
  const dispatch = useDispatch();
  const [{ data: volumeData }, refreshVolume] = useQueryVolumeStatus(true);

  const handleRefreshVolume = useCallback(
    async (needUpdateMuteIcon?: boolean) => {
      const res = await refreshVolume();
      // 请求被取消（组件卸载/重复调用）或后端未就绪时无返回数据，直接跳过
      if (!res) return;
      // 仅在需要更新静音图标且存在数据时刷新音量档位
      if (needUpdateMuteIcon && res.data) {
        const { volume, isMute } = res.data;

        if (isMute) {
          dispatch({ type: 'TASKAUDO', payload: 0 });
          return;
        }

        let aud = 3;
        if (volume < 70) aud = 2;
        if (volume < 30) aud = 1;
        if (volume == 0) aud = 0;
        dispatch({ type: 'TASKAUDO', payload: aud });
      }
    },
    [dispatch, refreshVolume]
  );

  useEffect(() => {
    handleRefreshVolume(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <GlobalConfigConfigContext.Provider
      value={{
        isMute: volumeData?.isMute || false,
        volume: volumeData?.volume || 0,
        refreshVolume: handleRefreshVolume,
      }}
    >
      {children}
    </GlobalConfigConfigContext.Provider>
  );
};

export const useGlobalConfigContext = () =>
  useContext(GlobalConfigConfigContext);
