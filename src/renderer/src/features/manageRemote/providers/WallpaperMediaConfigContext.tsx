import {
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  createContext,
} from 'react';
import { useRouteData } from '../../../hooks/useRouteData';
import {
  useWallpaperQuery,
  useWallpaperStartup,
  type DesktopWallpaperModel,
} from '../apis/wallpaper';
import { DesktopPlayKeys } from '../../videoDesktop/consts/desktopPlay';
import { Storage } from '../../../utils/storage';

// info 路由数据操作类型
type RouteDataActions = ReturnType<typeof useRouteData>[1];
// info 获取路由数据函数类型
type GetRouteData = RouteDataActions['getRouteData'];

// info 音频播放器实例类型（浏览器环境仅为HTMLAudioElement）
type AudioPlayerInstance = HTMLAudioElement;

// info 本地播放控制状态（存储在 localStorage）
type LocalPlayControl = {
  // info 播放|暂停
  playStatus: DesktopPlayKeys;
  // info 当前播放壁纸ID
  playId?: number;
  // info 当前播放壁纸地址
  playVideoPath?: string;
  // info 播放音量（0-100）
  playVolume: number;
};

// info 壁纸媒体配置Provider属性
type WallpaperMediaConfigProviderProps = {
  children: ReactNode;
};

// info localStorage 存储键前缀
const STORAGE_KEY_PREFIX = 'manage-wallpaper';

// info 获取指定壁纸窗口的 localStorage 键
const getStorageKey = (wallpaperId: string) =>
  `${STORAGE_KEY_PREFIX}-${wallpaperId}`;

// info 默认本地播放控制
const DEFAULT_CONTROL: LocalPlayControl = {
  playStatus: DesktopPlayKeys.Play,
  playVolume: 50,
};

// info 从 Storage 读取播放控制
const loadControl = (wallpaperId: string): LocalPlayControl => {
  try {
    const raw = Storage.get<LocalPlayControl | undefined>(
      getStorageKey(wallpaperId),
    );
    if (raw) {
      return { ...DEFAULT_CONTROL, ...raw };
    }
  } catch {
    // info 解析失败时使用默认值
  }
  return DEFAULT_CONTROL;
};

// info 保存播放控制到 Storage
const saveControl = (wallpaperId: string, control: LocalPlayControl) => {
  try {
    Storage.set(getStorageKey(wallpaperId), control);
  } catch {
    // info 存储失败时静默忽略
  }
};

// info 壁纸媒体配置类型
type WallpaperMediaConfig = {
  // info 获取路由数据
  getRouteData: GetRouteData;
  // info 壁纸标识
  wallpaperId: string;
  // info 播放控制数据（本地状态）
  control: LocalPlayControl;
  // info 更新播放控制（仅本地 localStorage）
  updateControl: (data: Partial<LocalPlayControl>) => void;
  // info 壁纸列表数据
  wallpaperList: DesktopWallpaperModel[];
  // info 当前播放的壁纸数据
  currentWallpaper: DesktopWallpaperModel | undefined;
  // info 刷新壁纸列表
  refreshList: () => Promise<void>;
  // info 音频播放器引用
  audioRef: React.MutableRefObject<AudioPlayerInstance | undefined>;
  // info 当前壁纸ID引用
  wallpaperNowRef: React.MutableRefObject<number | undefined>;
  // info 壁纸数据引用
  wallpaperDataRef: React.MutableRefObject<DesktopWallpaperModel | undefined>;
  // info 视频容器引用
  videoRef: React.MutableRefObject<HTMLDivElement | null>;
  // info 视频元素引用
  videoElementRef: React.MutableRefObject<HTMLVideoElement | null>;
};

// info 初始壁纸媒体配置
const InitialWallpaperMediaConfig: WallpaperMediaConfig = {
  getRouteData: (() => undefined) as GetRouteData,
  wallpaperId: '',
  control: DEFAULT_CONTROL,
  updateControl: () => {},
  wallpaperList: [],
  currentWallpaper: undefined,
  refreshList: async () => {},
  audioRef: { current: undefined },
  wallpaperNowRef: { current: undefined },
  wallpaperDataRef: { current: undefined },
  videoRef: { current: null },
  videoElementRef: { current: null },
};

// info 壁纸媒体配置上下文
const WallpaperMediaConfigContext = createContext(InitialWallpaperMediaConfig);

// info 壁纸媒体配置Provider
export const WallpaperMediaConfigProvider = ({
  children,
}: WallpaperMediaConfigProviderProps) => {
  // info 路由数据
  const [, { getRouteData }] = useRouteData();
  // info 壁纸标识
  const wallpaperId = getRouteData('wallpaperId') as string;

  // info 壁纸列表查询（从后端获取壁纸数据）
  const [{ data: wallpaperResponse }, refreshListRequest] = useWallpaperQuery();
  // info 壁纸启动数据（从后端获取初始播放状态）
  const [{ data: startupResponse }, refreshStartupRequest] =
    useWallpaperStartup();

  // info 本地播放控制状态
  const [control, setControl] = useState<LocalPlayControl>(() =>
    loadControl(wallpaperId),
  );
  // info 壁纸列表数据
  const [wallpaperList, setWallpaperList] = useState<
    DesktopWallpaperModel[]
  >([]);

  // info 音频播放器引用
  const audioRef = useRef<AudioPlayerInstance | undefined>(undefined);
  // info 当前壁纸ID引用
  const wallpaperNowRef = useRef<number | undefined>(undefined);
  // info 壁纸数据引用
  const wallpaperDataRef = useRef<DesktopWallpaperModel | undefined>(undefined);
  // info 视频容器引用
  const videoRef = useRef<HTMLDivElement | null>(null);
  // info 视频元素引用
  const videoElementRef = useRef<HTMLVideoElement | null>(null);

  // info 初始加载标记（防止重复请求）
  const initRef = useRef(false);
  // info refreshListRequest引用（避免useEffect依赖函数导致死循环）
  const refreshListRequestRef = useRef(refreshListRequest);
  refreshListRequestRef.current = refreshListRequest;
  // info refreshStartupRequest引用
  const refreshStartupRequestRef = useRef(refreshStartupRequest);
  refreshStartupRequestRef.current = refreshStartupRequest;

  // info 初始加载：请求后端壁纸列表数据（仅依赖wallpaperId，避免fetch函数引用变化导致死循环）
  useEffect(() => {
    if (wallpaperId && !initRef.current) {
      initRef.current = true;
      refreshListRequestRef.current({ data: {} });
      refreshStartupRequestRef.current({ data: { wallpaperId } });
    }
  }, [wallpaperId]);

  // info 壁纸列表数据更新
  useEffect(() => {
    if (wallpaperResponse?.data) {
      setWallpaperList(wallpaperResponse.data);
    }
  }, [wallpaperResponse]);

  // info 启动数据：首次加载时从后端获取初始播放壁纸，同步到本地
  useEffect(() => {
    if (startupResponse?.wallpaper) {
      const wp = startupResponse.wallpaper;
      const newControl: LocalPlayControl = {
        ...control,
        playId: wp.id,
        playVideoPath: wp.videoPath,
      };
      setControl(newControl);
      saveControl(wallpaperId, newControl);
      wallpaperNowRef.current = wp.id;
      wallpaperDataRef.current = wp;
    }
    // info 仅首次加载时执行
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startupResponse]);

  // info 当前播放的壁纸数据
  const currentWallpaper = useMemo(() => {
    if (control.playId === undefined) return undefined;
    return wallpaperList.find((wp) => wp.id === control.playId);
  }, [control.playId, wallpaperList]);

  // info 更新播放控制（仅本地 localStorage）
  const updateControl = useCallback(
    (data: Partial<LocalPlayControl>) => {
      setControl((prev) => {
        const next = { ...prev, ...data };
        saveControl(wallpaperId, next);
        return next;
      });
    },
    [wallpaperId],
  );

  // info 刷新壁纸列表
  const refreshList = useCallback(async () => {
    await refreshListRequest({ data: {} });
  }, [refreshListRequest]);

  // info 上下文值
  const value: WallpaperMediaConfig = useMemo(
    () => ({
      getRouteData,
      wallpaperId,
      control,
      updateControl,
      wallpaperList,
      currentWallpaper,
      refreshList,
      audioRef,
      wallpaperNowRef,
      wallpaperDataRef,
      videoRef,
      videoElementRef,
    }),
    [
      control,
      currentWallpaper,
      getRouteData,
      refreshList,
      updateControl,
      wallpaperId,
      wallpaperList,
    ],
  );

  return (
    <WallpaperMediaConfigContext.Provider value={value}>
      {children}
    </WallpaperMediaConfigContext.Provider>
  );
};

// info 获取壁纸媒体配置上下文
export const useWallpaperMediaConfigContext = () =>
  useContext(WallpaperMediaConfigContext);
