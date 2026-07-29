import React, { ReactNode, useContext, useMemo, useRef } from 'react';
import { useRouteData } from '../../../hooks/useRouteData';
import {
  useEditNowVideo,
  useWallpaperQuery,
  useWallpaperStartup,
} from '../apis/basics';
import { useDesktopPlayControlQuery } from '../../videoDesktop/apis/control';
import { ThreeAuto } from '../../../components/audioPlayer';
import { DesktopWallpaperModel } from '../../../../../main/utils/nodeServer/types/desktopWallpaper';

type RouteDataActions = ReturnType<typeof useRouteData>[1];
type GetRouteData = RouteDataActions['getRouteData'];

type EditNowVideoResult = ReturnType<typeof useEditNowVideo>;
type UpdateControl = EditNowVideoResult[1];

type DesktopPlayControlResult = ReturnType<typeof useDesktopPlayControlQuery>;
type ControlData = DesktopPlayControlResult[0]['data'];
type RefreshControl = DesktopPlayControlResult[1];

type WallpaperQueryResult = ReturnType<typeof useWallpaperQuery>;
type RefreshList = WallpaperQueryResult[1];

type WallpaperStartupResult = ReturnType<typeof useWallpaperStartup>;
type RefreshStartup = WallpaperStartupResult[1];

type WallpaperMediaConfigProviderProps = {
  children: ReactNode;
};

type WallpaperMediaConfig = {
  getRouteData: GetRouteData;
  wallpaperId: string;
  updateControl: UpdateControl;
  control: ControlData;
  refreshControl: RefreshControl;
  refreshList: RefreshList;
  refreshStartup: RefreshStartup;
  audioRef: React.MutableRefObject<ThreeAuto | HTMLAudioElement | undefined>;
  wallpaperNowRef: React.MutableRefObject<number | undefined>;
  wallpaperDataRef: React.MutableRefObject<DesktopWallpaperModel | undefined>;
  videoRef: React.MutableRefObject<HTMLDivElement | null>;
  videoElementRef: React.MutableRefObject<HTMLVideoElement | null>;
};

const InitialWallpaperMediaConfig: WallpaperMediaConfig = {
  getRouteData: (() => undefined) as GetRouteData,
  wallpaperId: '',
  updateControl: (() => undefined) as unknown as UpdateControl,
  control: undefined,
  refreshControl: (() =>
    Promise.resolve(
      {} as DesktopPlayControlResult[0],
    )) as unknown as RefreshControl,
  refreshList: (() =>
    Promise.resolve({} as WallpaperQueryResult[0])) as unknown as RefreshList,
  refreshStartup: (() =>
    Promise.resolve(
      {} as WallpaperStartupResult[0],
    )) as unknown as RefreshStartup,
  audioRef: { current: undefined },
  wallpaperNowRef: { current: undefined },
  wallpaperDataRef: { current: undefined },
  videoRef: { current: null },
  videoElementRef: { current: null },
};

const WallpaperMediaConfigContext = React.createContext(
  InitialWallpaperMediaConfig,
);

export const WallpaperMediaConfigProvider = ({
  children,
}: WallpaperMediaConfigProviderProps) => {
  const [, { getRouteData }] = useRouteData();
  const wallpaperId = getRouteData('wallpaperId') as string;

  const [, updateControl] = useEditNowVideo();
  const [{ data: control }, refreshControl] = useDesktopPlayControlQuery();
  const [, refreshList] = useWallpaperQuery();
  const [, refreshStartup] = useWallpaperStartup();

  const audioRef = useRef<ThreeAuto | HTMLAudioElement | undefined>(undefined);
  const wallpaperNowRef = useRef<number>(undefined);
  const wallpaperDataRef = useRef<DesktopWallpaperModel>(undefined);
  const videoRef = useRef<HTMLDivElement | null>(null);
  const videoElementRef = useRef<HTMLVideoElement | null>(null);

  const value: WallpaperMediaConfig = useMemo(
    () => ({
      getRouteData,
      wallpaperId,
      updateControl,
      control,
      refreshControl,
      refreshList,
      refreshStartup,
      audioRef,
      wallpaperNowRef,
      wallpaperDataRef,
      videoRef,
      videoElementRef,
    }),
    [
      control,
      getRouteData,
      refreshControl,
      refreshList,
      refreshStartup,
      updateControl,
      wallpaperId,
    ],
  );

  return (
    <WallpaperMediaConfigContext.Provider value={value}>
      {children}
    </WallpaperMediaConfigContext.Provider>
  );
};

export const useWallpaperMediaConfigContext = () =>
  useContext(WallpaperMediaConfigContext);
