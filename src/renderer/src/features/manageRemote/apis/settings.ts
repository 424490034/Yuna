import { useRequest } from '../../../hooks/useRequest';

// info macOS壁纸设置表数据模型
export type MacOSWallpaperSettingsModel = {
  // info 自增主键
  id: number;
  // info 显示器ID
  wallpaperId: string;
  // info 图标大小
  iconSize: string;
  // info 显示桌面图标
  showDesktopIcons: number;
  // info 性能监控开关
  performanceMonitorEnabled: number;
  // info 主题
  theme: string;
  // info 亮度
  brightness: number;
  // info 壁纸纯享模式
  pureWallpaperMode: number;
  // info 音频可视化开关
  audioVisualizationEnabled: number;
  // info 音频可视化样式
  audioVisualizationVariant: string;
  // info 音频来源
  audioVisualizationAudioSource: string;
  // info 精灵球开关
  kkOrbEnabled: number;
  // info 精灵球固定位置开关
  kkOrbFixedPositionEnabled: number;
  // info 精灵球位置X
  kkOrbPositionX: number;
  // info 精灵球位置Y
  kkOrbPositionY: number;
  // info 精灵球语音开关
  kkOrbVoiceEnabled: number;
  // info 精灵球语音引擎
  kkOrbVoiceEngine: string;
  // info 快捷应用窗口同步开关
  quickDockSyncEnabled: number;
  // info Dock停靠位置
  dockPosition: string;
  // info 菜单栏位置
  menuBarPosition: string;
  // info 创建时间
  createTime: number;
  // info 更新时间
  updateTime: number;
};

// info macOS壁纸设置查询请求
type MacOSWallpaperSettingsQueryRequest = {
  // info 显示器ID
  wallpaperId: string;
};

// info macOS壁纸设置更新请求
type MacOSWallpaperSettingsUpdateRequest = {
  // info 显示器ID
  wallpaperId: string;
  // info 需要更新的字段（排除只读字段）
  data: Partial<
    Omit<
      MacOSWallpaperSettingsModel,
      'id' | 'wallpaperId' | 'createTime' | 'updateTime'
    >
  >;
};

// info macOS壁纸设置重置请求
type MacOSWallpaperSettingsResetRequest = {
  // info 显示器ID
  wallpaperId: string;
};

// info macOS壁纸设置同步切换请求
type MacOSWallpaperSettingsSyncToggleRequest = {
  // info 显示器ID
  wallpaperId: string;
  // info 是否开启同步
  syncEnabled: boolean;
};

// info 查询macOS壁纸设置
export const useMacOSSettingsQuery = () =>
  useRequest<
    { data: MacOSWallpaperSettingsModel },
    MacOSWallpaperSettingsQueryRequest
  >(
    {
      url: '/wallpaper/macos-settings/query',
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 更新macOS壁纸设置
export const useMacOSSettingsUpdate = () =>
  useRequest<
    { data: MacOSWallpaperSettingsModel },
    MacOSWallpaperSettingsUpdateRequest
  >(
    {
      url: '/wallpaper/macos-settings/update',
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 重置macOS壁纸设置
export const useMacOSSettingsReset = () =>
  useRequest<
    { data: MacOSWallpaperSettingsModel },
    MacOSWallpaperSettingsResetRequest
  >(
    {
      url: '/wallpaper/macos-settings/reset',
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 切换快捷应用同步模式
export const useMacOSSettingsSyncToggle = () =>
  useRequest<
    { data: MacOSWallpaperSettingsModel },
    MacOSWallpaperSettingsSyncToggleRequest
  >(
    {
      url: '/wallpaper/macos-settings/sync/toggle',
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info macOS快捷方式表数据模型
export type MacOSQuickDockModel = {
  // info 自增主键
  id: number;
  // info 显示器ID（__GLOBAL__表示全局同步数据）
  wallpaperId: string;
  // info 快捷方式路径
  lnkPath: string;
  // info 应用名称
  name: string;
  // info 图标路径
  iconPath: string;
  // info 排序
  sortOrder: number;
  // info 创建时间
  createTime: number;
  // info 更新时间
  updateTime: number;
};

// info macOS快捷方式查询请求
type MacOSQuickDockQueryRequest = {
  // info 显示器ID
  wallpaperId: string;
  // info 是否同步模式
  syncEnabled: boolean;
};

// info macOS快捷方式添加请求
type MacOSQuickDockAddRequest = {
  // info 显示器ID
  wallpaperId: string;
  // info 快捷方式路径
  lnkPath: string;
  // info 应用名称
  name: string;
  // info 图标路径
  iconPath: string;
  // info 是否同步模式
  syncEnabled: boolean;
};

// info macOS快捷方式移除请求
type MacOSQuickDockRemoveRequest = {
  // info 显示器ID
  wallpaperId: string;
  // info 快捷方式路径
  lnkPath: string;
  // info 是否同步模式
  syncEnabled: boolean;
};

// info macOS快捷方式排序请求
type MacOSQuickDockReorderRequest = {
  // info 显示器ID
  wallpaperId: string;
  // info 排序项列表
  items: Array<{
    // info 快捷方式路径
    lnkPath: string;
    // info 排序序号
    sortOrder: number;
  }>;
  // info 是否同步模式
  syncEnabled: boolean;
};

// info 查询快捷方式
export const useMacOSQuickDockQuery = () =>
  useRequest<{ data: MacOSQuickDockModel[] }, MacOSQuickDockQueryRequest>(
    {
      url: '/wallpaper/macos-quick-dock/query',
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 添加快捷方式
export const useMacOSQuickDockAdd = () =>
  useRequest<{ data: MacOSQuickDockModel[] }, MacOSQuickDockAddRequest>(
    {
      url: '/wallpaper/macos-quick-dock/add',
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 移除快捷方式
export const useMacOSQuickDockRemove = () =>
  useRequest<{ data: MacOSQuickDockModel[] }, MacOSQuickDockRemoveRequest>(
    {
      url: '/wallpaper/macos-quick-dock/remove',
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 排序快捷方式
export const useMacOSQuickDockReorder = () =>
  useRequest<{ data: MacOSQuickDockModel[] }, MacOSQuickDockReorderRequest>(
    {
      url: '/wallpaper/macos-quick-dock/reorder',
      method: 'post',
    },
    {
      manual: true,
    },
  );
