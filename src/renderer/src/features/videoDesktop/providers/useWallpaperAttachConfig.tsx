import React, {
  useContext,
  ReactNode,
  useCallback,
  useMemo,
  useState,
  useEffect,
} from 'react';
import {
  WallpaperAttachConfigType,
  DefaultWallpaperAttachConfig,
} from '../../../../../main/utils/nodeServer/types/desktopWallpaper/wallpaperAttachConfig';
import type {
  WallpaperDiagnosticResponse,
  WallpaperDiagnosticRequest,
} from '../../../../../main/utils/nodeServer/types/desktopWallpaper/wallpaperAttachConfig';
import type { WindowsVersionInfo } from '../../../../../main/types/native';
import {
  useWallpaperAttachConfigQuery,
  useWallpaperAttachConfigEdit,
  useWallpaperDiagnostic,
  useWallpaperRebuildWindow,
  useWallpaperWindowsVersionQuery,
} from '../apis/attachConfig';

// info 壁纸窗口附加配置 Context 类型
type WallpaperAttachConfigContextType = {
  // info 当前附加配置
  attachConfig: WallpaperAttachConfigType;
  // info 是否正在加载
  loading: boolean;
  // info 是否正在重建窗口
  rebuilding: boolean;
  // info Windows版本信息
  winVersion: WindowsVersionInfo | null;
  // info 保存配置(不重建窗口)
  handleSaveConfig: (data: Partial<WallpaperAttachConfigType>) => Promise<void>;
  // info 应用配置(保存+重建窗口)
  handleApplyConfig: (
    data: Partial<WallpaperAttachConfigType>,
  ) => Promise<void>;
  // info 刷新配置
  refreshConfig: () => void;
  // info 执行诊断操作
  handleDiagnostic: (
    action: WallpaperDiagnosticRequest['action'],
  ) => Promise<WallpaperDiagnosticResponse>;
};

const InitialContext: WallpaperAttachConfigContextType = {
  attachConfig: DefaultWallpaperAttachConfig,
  loading: false,
  rebuilding: false,
  winVersion: null,
  handleSaveConfig: async () => {},
  handleApplyConfig: async () => {},
  refreshConfig: () => {},
  handleDiagnostic: async () => ({ action: 'healthCheck', data: null }),
};

const WallpaperAttachConfigContext = React.createContext(InitialContext);

type WallpaperAttachConfigProviderProps = {
  children: ReactNode;
};

export const WallpaperAttachConfigProvider = ({
  children,
}: WallpaperAttachConfigProviderProps) => {
  // info 重建中状态
  const [rebuilding, setRebuilding] = useState(false);
  // info 本地配置缓存
  const [localConfig, setLocalConfig] = useState<WallpaperAttachConfigType>(
    DefaultWallpaperAttachConfig,
  );

  // info 查询配置
  const [{ data: configData, loading: configLoading }, fetchConfig] =
    useWallpaperAttachConfigQuery();
  // info 编辑配置
  const [, fetchEdit] = useWallpaperAttachConfigEdit();
  // info 诊断
  const [, fetchDiagnostic] = useWallpaperDiagnostic();
  // info 重建窗口
  const [, fetchRebuild] = useWallpaperRebuildWindow();
  // info Windows版本
  const [{ data: winVersionData }] = useWallpaperWindowsVersionQuery();

  // info 同步远程配置到本地
  useEffect(() => {
    if (configData) {
      setLocalConfig(configData);
    }
  }, [configData]);

  // info 当前配置
  const attachConfig = useMemo(() => localConfig, [localConfig]);

  // info Windows版本
  const winVersion = useMemo(() => winVersionData ?? null, [winVersionData]);

  // info 保存配置(不重建窗口)
  const handleSaveConfig = useCallback(
    async (data: Partial<WallpaperAttachConfigType>) => {
      const { data: newData } = await fetchEdit({ data });
      if (newData) {
        setLocalConfig(newData);
      }
    },
    [fetchEdit],
  );

  // info 应用配置(保存+重建窗口)
  const handleApplyConfig = useCallback(
    async (data: Partial<WallpaperAttachConfigType>) => {
      setRebuilding(true);
      try {
        const { data: newData } = await fetchEdit({ data });
        if (newData) {
          setLocalConfig(newData);
        }
        await fetchRebuild({ data: { immediate: true } });
      } finally {
        setTimeout(() => {
          setRebuilding(false);
        }, 3000);
      }
    },
    [fetchEdit, fetchRebuild],
  );

  // info 刷新配置
  const refreshConfig = useCallback(() => {
    fetchConfig();
  }, [fetchConfig]);

  // info 执行诊断操作
  const handleDiagnostic = useCallback(
    async (action: WallpaperDiagnosticRequest['action']) => {
      const { data } = await fetchDiagnostic({ data: { action } });
      return data ?? { action, data: null };
    },
    [fetchDiagnostic],
  );

  const loading = configLoading;

  const contextValue = useMemo(
    () => ({
      attachConfig,
      loading,
      rebuilding,
      winVersion,
      handleSaveConfig,
      handleApplyConfig,
      refreshConfig,
      handleDiagnostic,
    }),
    [
      attachConfig,
      loading,
      rebuilding,
      winVersion,
      handleSaveConfig,
      handleApplyConfig,
      refreshConfig,
      handleDiagnostic,
    ],
  );

  return (
    <WallpaperAttachConfigContext.Provider value={contextValue}>
      {children}
    </WallpaperAttachConfigContext.Provider>
  );
};

export const useWallpaperAttachConfigContext = () =>
  useContext(WallpaperAttachConfigContext);
