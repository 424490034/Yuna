import React, {
  useContext,
  ReactNode,
  useState,
  useCallback,
  useEffect,
} from 'react';
import { AllReducers } from '../../../reducers';
import { useDispatch, useSelector } from 'react-redux';
import { useDebouncedCallback } from 'use-debounce';
import { DesktopMenuKey } from '../consts/desktopMenu';
import { DefIcon } from '../../../reducers/apps';
import { DesktopPlayPattern } from '../consts/desktopPlayPattern';
import {
  useDesktopPlayControlEdit,
  useDesktopPlayControlQuery,
} from '../apis/control';
import { DesktopPlayControlQueryResponse } from '../../../../../main/utils/nodeServer/server/desktopWallpaper/control/query';
import { DesktopPlayControlEditRequest } from '../../../../../main/utils/nodeServer/server/desktopWallpaper/control/edit';
import { DesktopVideoPlayControlType } from '../../../../../main/utils/nodeServer/types/desktopWallpaper/desktopVideoPlayControl';
import { DesktopPlayKeys } from '../consts/desktopPlay';
import { IpcMainKey } from '../../../consts/ipcRenderer';
import { VideoDesktopPlayListQueryResponse } from '../../../../../main/utils/nodeServer/server/desktopWallpaper/playList/query';
import { useWallpaperPlayListQuery } from '../apis/playList';
import { useDesktopWallpaperDetail } from '../apis/list';
import { DesktopWallpaperModel } from '../../../../../main/utils/nodeServer/types/desktopWallpaper';

type UseDesktopMenuConfigConfigProviderProps = {
  children: ReactNode;
};

type ParamsType = Record<string, unknown>;

type UseDesktopMenuConfigConfig = {
  desktopMenuKey: DesktopMenuKey; // info 顶部tabKey
  handleRefreshControl: () => void;
  handleRefreshPlayList: () => void;
  handleEditDesktopMenu: (
    tabKey: DesktopMenuKey,
    config?: RestChildTabProps,
  ) => void; // info 修改顶部tab函数
  handleUpdateControl: (data: DesktopPlayControlEditRequest) => void;
  params: ParamsType;
  desktopApp: DefIcon;
  control: DesktopPlayControlQueryResponse;
  playListLoading: boolean;
  playListData?: VideoDesktopPlayListQueryResponse;
  wallpaperInfo?: DesktopWallpaperModel;
  // MediaLibrary 浏览器相关状态与操作
  mediaLibraryUrl: string;
  mediaLibraryIsTyping: boolean;
  mediaLibraryHist: string[];
  handleMediaLibraryUrlChange: (newUrl: string) => void;
  handleMediaLibraryGoBack: () => void;
  handleMediaLibraryGoForward: () => void;
};

type RestChildTabProps = {
  params?: ParamsType;
};

const InitialUseDesktopMenuConfigConfig: UseDesktopMenuConfigConfig = {
  desktopMenuKey: DesktopMenuKey.MediaLibrary,
  handleEditDesktopMenu: () => undefined,
  handleUpdateControl: () => undefined,
  handleRefreshControl: () => undefined,
  handleRefreshPlayList: () => undefined,
  params: {},
  desktopApp: {} as DefIcon,
  control: {} as DesktopPlayControlQueryResponse,
  playListData: {} as VideoDesktopPlayListQueryResponse,
  playListLoading: false,
  mediaLibraryUrl: 'https://haowallpaper.com/homeView',
  mediaLibraryIsTyping: false,
  mediaLibraryHist: [
    'https://haowallpaper.com/homeView',
    'https://haowallpaper.com/homeView',
  ],
  handleMediaLibraryUrlChange: () => undefined,
  handleMediaLibraryGoBack: () => undefined,
  handleMediaLibraryGoForward: () => undefined,
};

const DesktopMenuConfigConfigContext = React.createContext(
  InitialUseDesktopMenuConfigConfig,
);

const initControl: DesktopVideoPlayControlType = {
  playPattern: DesktopPlayPattern.Cycle,
  playVolume: 100,
  playStatus: DesktopPlayKeys.Play,
  quickLock: false,
  wallpaperPlayerListPattern: 'initPlayer',
};

export const DesktopMenuConfigConfigProvider = ({
  children,
}: UseDesktopMenuConfigConfigProviderProps) => {
  const dispatch = useDispatch();

  const [{ loading: playListLoading, data: playListData }, refreshPlayList] =
    useWallpaperPlayListQuery();

  const [{ data: wallpaperInfo }, getWallpaperInfo] =
    useDesktopWallpaperDetail();

  // info 全局控制器
  const [{ data: control }, refresh] = useDesktopPlayControlQuery();

  const [, updateControl] = useDesktopPlayControlEdit();

  const wnapp = useSelector((state: AllReducers) => state.apps.desktops);

  const [desktopMenuKey, setProjectTabKey] = useState<DesktopMenuKey>(
    DesktopMenuKey.MediaConfig,
  );

  const [params, setParams] = useState<ParamsType>({});

  // MediaLibrary 浏览器相关状态
  const [mediaLibraryUrl, setMediaLibraryUrl] = useState<string>(
    'https://haowallpaper.com',
  );
  const [mediaLibraryIsTyping, setMediaLibraryTyping] =
    useState<boolean>(false);
  const [mediaLibraryHist, setMediaLibraryHist] = useState<string[]>([]);

  const handleRegisterElectron = useDebouncedCallback(
    () => {
      window.electron?.ipcRenderer.once(
        IpcMainKey.WallpaperPostToMainRefreshControl,
        () => {
          refresh();
          handleRegisterElectron();
        },
      );
    },
    200,
    {
      leading: false,
      trailing: true,
    },
  );

  useEffect(() => {
    if (!wnapp.hide && wnapp.params) {
      const pageParams = wnapp.params;
      if (pageParams.desktopMenuKey) {
        setProjectTabKey(pageParams.desktopMenuKey as DesktopMenuKey);
      }

      if (pageParams.params) {
        setParams(pageParams.params as ParamsType);
      }

      dispatch({
        payload: 'clearParams',
        type: 'PROJECT',
      });
    }
    if (!wnapp.hide) {
      refresh();
    }
  }, [dispatch, handleRegisterElectron, refresh, wnapp.hide, wnapp.params]);

  const handleUpdateControl = async (data: DesktopPlayControlEditRequest) => {
    (async (refresh, updateControl) => {
      await updateControl({
        data,
      });
      refresh();
    })(refresh, updateControl);
  };

  const handleEditDesktopMenu = useCallback(
    (tabKey: DesktopMenuKey, { params = {} }: RestChildTabProps = {}) => {
      setProjectTabKey(tabKey);

      if (params) setParams(params);
    },
    [],
  );

  // MediaLibrary URL 变化处理（提供给 WebviewComponent 的 onUrlChange）
  const handleMediaLibraryUrlChange = useCallback((newUrl: string) => {
    setMediaLibraryUrl((current) => {
      setMediaLibraryHist((prevHist) => {
        // 如果是通过“后退/前进”导致的 URL 变化（命中 prev 或 next），不要覆写历史
        if (newUrl === prevHist[0] || newUrl === prevHist[1]) {
          return prevHist;
        }
        // 正常导航：当前成为后退目标，newUrl 成为前进目标
        return [current, newUrl];
      });
      return newUrl;
    });
    setMediaLibraryTyping(false);
  }, []);

  // MediaLibrary 后退
  const handleMediaLibraryGoBack = useCallback(() => {
    const prevUrl = mediaLibraryHist[0];
    if (prevUrl && prevUrl !== mediaLibraryUrl) {
      // 后退：把“旧的当前”写入 next，保持 prev 不变
      setMediaLibraryHist(([prev]) => [prev, mediaLibraryUrl]);
      setMediaLibraryUrl(prevUrl);
      setMediaLibraryTyping(false);
    }
  }, [mediaLibraryHist, mediaLibraryUrl]);

  // MediaLibrary 前进
  const handleMediaLibraryGoForward = useCallback(() => {
    const nextUrl = mediaLibraryHist[1];
    if (nextUrl && nextUrl !== mediaLibraryUrl) {
      // 前进：把“旧的当前”写入 prev，保持 next 不变
      setMediaLibraryHist(([, next]) => [mediaLibraryUrl, next]);
      setMediaLibraryUrl(nextUrl);
      setMediaLibraryTyping(false);
    }
  }, [mediaLibraryHist, mediaLibraryUrl]);

  useEffect(() => {
    handleRegisterElectron();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (control && control.playId !== undefined) {
      getWallpaperInfo({
        data: {
          id: control.playId,
        },
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [control]);
  return (
    <DesktopMenuConfigConfigContext.Provider
      value={{
        handleRefreshControl: refresh,
        desktopMenuKey,
        handleEditDesktopMenu,
        handleUpdateControl,
        desktopApp: wnapp,
        params,
        control: control || initControl,
        playListData,
        playListLoading,
        handleRefreshPlayList: refreshPlayList,
        wallpaperInfo,
        mediaLibraryUrl,
        mediaLibraryIsTyping,
        mediaLibraryHist,
        handleMediaLibraryUrlChange,
        handleMediaLibraryGoBack,
        handleMediaLibraryGoForward,
      }}
    >
      {children}
    </DesktopMenuConfigConfigContext.Provider>
  );
};

export const useDesktopMenuConfigContext = () =>
  useContext(DesktopMenuConfigConfigContext);
