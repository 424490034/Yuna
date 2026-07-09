export type ElectronControlType = {
  isOpenVideoWallPaper: boolean; // info 是否开启乐享壁纸
  isOpenAppShortcut: boolean; // info 是否开启桌面应用快捷方式注册
  isOpenGameMode: boolean; // info 是否开启游戏模式
  isTraceEnabled: boolean; // info 是否开启 OTel 链路追踪（生产构建也可启用）
  createTime?: number; // info 初始化时间
  updateTime?: number; // info 配置修改时间
};

export enum ElectronControlKey {
  IsOpenVideoWallPaper = 'isOpenVideoWallPaper', // info 是否开启乐享壁纸
  IsOpenAppShortcut = 'isOpenAppShortcut', // info 是否开启桌面应用快捷方式注册
  IsOpenGameMode = 'isOpenGameMode', // info 是否开启游戏模式
  IsTraceEnabled = 'isTraceEnabled', // info 是否开启 OTel 链路追踪
}
