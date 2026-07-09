// info macOS壁纸设置表数据模型
export type MacOSWallpaperSettingsModel = {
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

// info macOS快捷方式表数据模型
export type MacOSQuickDockModel = {
  id: number;
  // info 显示器ID (__GLOBAL__表示全局同步数据)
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

// info 全局快捷方式标识常量
export const GLOBAL_WALLPAPER_ID = '__GLOBAL__';

// info macOS壁纸设置查询请求
export type MacOSWallpaperSettingsQueryRequest = {
  wallpaperId: string;
};

// info macOS壁纸设置更新请求
export type MacOSWallpaperSettingsUpdateRequest = {
  wallpaperId: string;
  data: Partial<Omit<MacOSWallpaperSettingsModel, 'id' | 'wallpaperId' | 'createTime' | 'updateTime'>>;
};

// info macOS壁纸设置重置请求
export type MacOSWallpaperSettingsResetRequest = {
  wallpaperId: string;
};

// info macOS快捷方式查询请求
export type MacOSQuickDockQueryRequest = {
  wallpaperId: string;
  // info 是否同步模式
  syncEnabled: boolean;
};

// info macOS快捷方式添加请求
export type MacOSQuickDockAddRequest = {
  wallpaperId: string;
  lnkPath: string;
  name: string;
  iconPath: string;
  // info 是否同步模式
  syncEnabled: boolean;
};

// info macOS快捷方式移除请求
export type MacOSQuickDockRemoveRequest = {
  wallpaperId: string;
  lnkPath: string;
  // info 是否同步模式
  syncEnabled: boolean;
};

// info macOS快捷方式排序请求
export type MacOSQuickDockReorderRequest = {
  wallpaperId: string;
  items: Array<{
    lnkPath: string;
    sortOrder: number;
  }>;
  // info 是否同步模式
  syncEnabled: boolean;
};
