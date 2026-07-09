import { DesktopPlayKeys } from '../../../../../renderer/src/features/videoDesktop/consts/desktopPlay';
import { DesktopPlayPattern } from '../../../../../renderer/src/features/videoDesktop/consts/desktopPlayPattern';

export type DesktopVideoPlayControlType = {
  // info 播放循环模式
  playPattern: DesktopPlayPattern;
  // info 默认全局音量
  playVolume: number;
  // info 播放|暂停
  playStatus: DesktopPlayKeys;
  // info 是否锁定控制面板
  quickLock: boolean;
  // info 当前播放视频id
  playId?: number;
  // info 当前播放视频地址
  playVideoPath?: string;
  // info 不同显示器单独播放缓存（键：wallpaperId）
  wallpaperAssignPlay?: Record<
    string,
    {
      playId?: number;
      playVideoPath?: string;
    }
  >;
  // info 最后修改时间
  updateTime?: number;
  // info 创建时间
  createTime?: number;
  // info 乐享壁纸窗口单独通信id
  wallpaperIds?: string[];
  // info 乐享壁纸窗口单独音量
  wallpaperVolumes?: Record<string, number>;
  // info 乐享壁纸合辑指定-默认全部
  wallpaperPlayerListPattern: 'initPlayer' | number;
};
