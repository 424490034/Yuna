// 导入 Dock 相关的类型定义与常量配置
import {
  App,
  DockInitMenuLogo,
  DockInitMenuNameDict,
  DockInitMenuNames,
  DockItem,
  SystemDockType,
} from '../consts/dock';

// 创建启动台内置 Dock 项
export const createLaunchpadInternalDockItem = (): DockItem => {
  // 构建启动台应用对象
  const app: App = {
    id: DockInitMenuNames.Launchpad,
    name: DockInitMenuNameDict[DockInitMenuNames.Launchpad],
    icon: DockInitMenuLogo[DockInitMenuNames.Launchpad],
    isRunning: false,
    isMinimized: false,
    type: SystemDockType.YuanApp,
  };

  // 返回启动台 Dock 项配置
  return {
    id: DockInitMenuNames.Launchpad,
    app,
    isPinned: false,
    order: -1,
    type: SystemDockType.YuanApp,
  };
};

// 创建常用文件内置 Dock 项
export const createCommonFilesInternalDockItem = (): DockItem => {
  // 构建常用文件应用对象
  const app: App = {
    id: DockInitMenuNames.CommonFiles,
    name: DockInitMenuNameDict[DockInitMenuNames.CommonFiles],
    icon: DockInitMenuLogo[DockInitMenuNames.CommonFiles],
    isRunning: false,
    isMinimized: false,
    type: SystemDockType.YuanApp,
  };

  // 返回常用文件 Dock 项配置
  return {
    id: DockInitMenuNames.CommonFiles,
    app,
    isPinned: false,
    order: -1,
    type: SystemDockType.YuanApp,
  };
};
