import { AnimateTypeKeys } from '../../../../../renderer/src/features/videoDesktop/consts/animateType';
import { MusicWallpaperTypeKeys } from '../../../../../renderer/src/features/videoDesktop/consts/musicWallpaperType';
import { WallpaperTypeKeys } from '../../../../../renderer/src/features/videoDesktop/consts/wallpaperType';

export type DesktopWallpaperModel = {
  // info 自增id
  id: number;
  // info 壁纸名称
  name: string;
  // info 壁纸类型 - 线上 or 本地
  type?: string;
  // info 壁纸备注
  remark?: string;
  // info 壁纸类型 - 图片 or 视频
  wallpaperType: string;
  // info 乐享壁纸地址
  videoPath?: string;
  // info 乐享壁纸封面地址
  videoPreviewPath?: string;
  // info 壁纸标签
  tags: string;
  // info 图片壁纸地址
  imagePath?: string;
  // info 图片壁纸动效类型
  animateType?: string;
  // info 图片选择对应动效
  imageAnimateType?: string;
  // info 音频可视化类型
  imageAudioType?: string;
  // info 音频可视化指定音乐地址
  imageAudioPath?: string;
};

// info 用于批量创建的类型
export type BatchCreateDesktopWallpaper = {
  // info 壁纸名称
  name: string;
  // info 壁纸类型 - 线上 or 本地
  type?: string;
  // info 壁纸备注
  remark?: string;
  // info 壁纸标签
  tags: string;
  // info 是否创建壁纸合辑
  createWallpaperPlayList: boolean;
  // info 需创建的合辑名称
  wallpaperPlayListName?: string;
  // info 批量壁纸组
  wallpaperData: {
    // info 壁纸地址
    wallpaperPath: string;
    // info 壁纸预览地址
    wallpaperPreviewPath: string;
    // info 图片选择对应动效
    imageAnimateType?: string;
    // info 音频可视化类型
    imageAudioType?: MusicWallpaperTypeKeys;
    // info 音频可视化指定音乐地址
    imageAudioPath?: string;
    // info 壁纸类型 - 图片 or 视频
    wallpaperType?: WallpaperTypeKeys;
    // info 图片壁纸动效类型
    animateType?: AnimateTypeKeys;
  }[];
};
