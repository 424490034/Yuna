// info 单个壁纸窗口信息类型
export type WallpaperWindowItem = {
  // info 壁纸窗口通信ID
  wallpaperWindowId: string;
  // info 窗口序号(从1开始)
  index: number;
  // info 窗口分辨率
  resolution: string;
  // info 当前展示的壁纸名称(无壁纸时为 - )
  wallpaperName: string;
};

// info 壁纸窗口列表查询响应类型
export type WallpaperWindowsQueryResponse = {
  // info 壁纸窗口列表
  windows: WallpaperWindowItem[];
};
