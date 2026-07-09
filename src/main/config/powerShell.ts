import path from 'path';
import { app } from 'electron';
import { isDevelopment } from './config';

const appPath = app.getAppPath();

// info pdf操作文件夹地址
export const POWER_SHELL_FOLDER_PATH = path.join(
  appPath,
  isDevelopment ? './assets/powershell' : '../assets/powershell',
);

// info 开始幻灯片播放 路径
export const POWER_SHELL_START_PPT_PATH = path.join(
  appPath,
  isDevelopment
    ? './assets/powershell/startSlideshow.ps1'
    : '../assets/powershell/startSlideshow.ps1',
);

export const POWER_SHELL_HIDDEN_COMPUTER_ICON = path.join(
  appPath,
  isDevelopment
    ? './assets/powershell/hiddenComputerIcon.ps1'
    : '../assets/powershell/hiddenComputerIcon.ps1',
);

export const POWER_SHELL_SHOW_COMPUTER_ICON = path.join(
  appPath,
  isDevelopment
    ? './assets/powershell/showComputerIcon.ps1'
    : '../assets/powershell/showComputerIcon.ps1',
);

// info 停止幻灯片播放 路径
export const POWER_SHELL_STOP_PPT_PATH = path.join(
  appPath,
  isDevelopment
    ? './assets/powershell/stopSlideshow.ps1'
    : '../assets/powershell/stopSlideshow.ps1',
);

// info 指定页面幻灯片播放 路径
export const POWER_SHELL_GOTO_PPT_PATH = path.join(
  appPath,
  isDevelopment
    ? './assets/powershell/gotoSlide.ps1'
    : '../assets/powershell/gotoSlide.ps1',
);

// info 幻灯片下一页播放 路径
export const POWER_SHELL_NEXT_PPT_PATH = path.join(
  appPath,
  isDevelopment
    ? './assets/powershell/nextAnimation.ps1'
    : '../assets/powershell/nextAnimation.ps1',
);

// info 幻灯片上一页播放 路径
export const POWER_SHELL_PREV_PPT_PATH = path.join(
  appPath,
  isDevelopment
    ? './assets/powershell/prevAnimation.ps1'
    : '../assets/powershell/prevAnimation.ps1',
);

// info 获取当前幻灯片的索引
export const POWER_SHELL_CURRENT_PPT_PATH = path.join(
  appPath,
  isDevelopment
    ? './assets/powershell/currentSlideIndex.ps1'
    : '../assets/powershell/currentSlideIndex.ps1',
);
