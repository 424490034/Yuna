import path from 'path';
import { THUMBAR_FOLDER_PATH } from '../../config/config';
import MainWindow from '../nodeServer/mainWindow';
import { nativeImage } from 'electron';
import {
  DesktopPlayDict,
  DesktopPlayKeys,
} from '../../../renderer/src/features/videoDesktop/consts/desktopPlay';
import { LastVideo, NextVideo, VideoPlayOrPause } from '../desktopWindow';

// 图标路径配置
const ICON_PATHS = {
  [DesktopPlayKeys.Play]: path.join(THUMBAR_FOLDER_PATH, 'play.png'),
  [DesktopPlayKeys.Pause]: path.join(THUMBAR_FOLDER_PATH, 'pause.png'),
  left: path.join(THUMBAR_FOLDER_PATH, 'left.png'),
  right: path.join(THUMBAR_FOLDER_PATH, 'right.png'),
};

function getCachedIcons() {
  if (!nativeImage || typeof nativeImage.createFromPath !== 'function') {
    return undefined as unknown as {
      [DesktopPlayKeys.Play]: Electron.NativeImage;
      [DesktopPlayKeys.Pause]: Electron.NativeImage;
      left: Electron.NativeImage;
      right: Electron.NativeImage;
    };
  }
  return {
    [DesktopPlayKeys.Play]: nativeImage.createFromPath(
      ICON_PATHS[DesktopPlayKeys.Play],
    ),
    [DesktopPlayKeys.Pause]: nativeImage.createFromPath(
      ICON_PATHS[DesktopPlayKeys.Pause],
    ),
    left: nativeImage.createFromPath(ICON_PATHS.left),
    right: nativeImage.createFromPath(ICON_PATHS.right),
  };
}

export function setThumbarMenus(state: DesktopPlayKeys) {
  const mainWindow = MainWindow.getMainWindow();
  if (!mainWindow?.setThumbarButtons) return;
  const CACHED_ICONS = getCachedIcons();
  if (!CACHED_ICONS) return;

  // 动态中间按钮配置
  const middleButton = {
    tooltip: DesktopPlayDict[state],
    icon: CACHED_ICONS[state],
    click: () => handlePlayPauseClick(state),
  };

  mainWindow.setThumbarButtons([
    createButton('上一首', CACHED_ICONS.left, handlePrevious),
    middleButton,
    createButton('下一首', CACHED_ICONS.right, handleNext),
  ]);
}

// 工具函数：创建按钮对象
function createButton(
  tooltip: string,
  icon: Electron.NativeImage,
  clickHandler: () => void,
) {
  return { tooltip, icon, click: clickHandler };
}

// 点击事件处理函数
function handlePlayPauseClick(currentState: DesktopPlayKeys) {
  const playStatus =
    currentState === DesktopPlayKeys.Play
      ? DesktopPlayKeys.Pause
      : DesktopPlayKeys.Play;
  VideoPlayOrPause(playStatus);
}

function handlePrevious() {
  LastVideo();
}

function handleNext() {
  NextVideo();
}

export function clearThumbarMenus() {
  const mainWindow = MainWindow.getMainWindow();
  if (!mainWindow?.setThumbarButtons) return;

  mainWindow.setThumbarButtons([]);
}
