import { LogicFuncProps } from '../../../publicRouter';
import { DesktopWallpaper } from '../../../store/desktopWallpaper';
import { DesktopWallpaperModel } from '../../../types/desktopWallpaper';

// info 壁纸标签枚举
export enum WallpaperTagKeys {
  Nature = 'nature',
  Anime = 'anime',
  Game = 'game',
  Movie = 'movie',
  Animal = 'animal',
  City = 'city',
  Abstract = 'abstract',
  Science = 'science',
  Music = 'music',
  Holiday = 'holiday',
  Sport = 'sport',
  Other = 'other',
}

// info 壁纸标签中文映射
export const WallpaperTagDict: Record<WallpaperTagKeys, string> = {
  [WallpaperTagKeys.Nature]: '自然风景',
  [WallpaperTagKeys.Anime]: '动漫',
  [WallpaperTagKeys.Game]: '游戏',
  [WallpaperTagKeys.Movie]: '影视',
  [WallpaperTagKeys.Animal]: '动物',
  [WallpaperTagKeys.City]: '城市',
  [WallpaperTagKeys.Abstract]: '抽象',
  [WallpaperTagKeys.Science]: '科技',
  [WallpaperTagKeys.Music]: '音乐',
  [WallpaperTagKeys.Holiday]: '节日',
  [WallpaperTagKeys.Sport]: '运动',
  [WallpaperTagKeys.Other]: '其他',
};

// info 新增壁纸请求类型
export type DesktopWallpaperPublicAddRequest = {
  // info 壁纸名称
  name: string;
  // info 壁纸来源类型 local(本地) / serve(云服务)
  type?: string;
  // info 壁纸媒体类型 video(视频壁纸) / image(图片壁纸)
  wallpaperType: string;
  // info 视频壁纸文件路径 wallpaperType为video时必填
  videoPath?: string;
  // info 视频封面/预览图路径
  videoPreviewPath?: string;
  // info 图片壁纸文件路径 wallpaperType为image时必填
  imagePath?: string;
  // info 壁纸标签 从预定义枚举中选择
  tags?: string[];
  // info 壁纸备注说明
  remark?: string;
  // info 图片壁纸动效类型 static(静态) / music(音乐可视化) 仅wallpaperType为image时有效
  animateType?: string;
  // info 图片选择对应动效 仅wallpaperType为image时有效
  imageAnimateType?: string;
  // info 音频可视化类型 desktop(桌面音频可视化) / assignMusic(指定音乐可视化) / onlyMusic(仅播放音乐) 仅animateType为music时有效
  imageAudioType?: string;
  // info 音频可视化指定音乐地址 仅imageAudioType为assignMusic时必填
  imageAudioPath?: string;
};

type DesktopWallpaperPublicAddProps = LogicFuncProps<
  string,
  DesktopWallpaperPublicAddRequest
>;

// info 新增壁纸公共服务
export default async function (
  requestData: DesktopWallpaperPublicAddProps,
): Promise<string> {
  const {
    requestBody: { body },
  } = requestData;

  // info 组装壁纸数据 tags数组转逗号拼接字符串
  const wallpaperData: Omit<DesktopWallpaperModel, 'id'> = {
    name: body.name,
    type: body.type || 'local',
    wallpaperType: body.wallpaperType,
    videoPath: body.videoPath,
    videoPreviewPath: body.videoPreviewPath,
    imagePath: body.imagePath,
    tags: body.tags?.join(',') || '',
    remark: body.remark,
    animateType: body.animateType,
    imageAnimateType: body.imageAnimateType,
    imageAudioType: body.imageAudioType,
    imageAudioPath: body.imageAudioPath,
  };

  await DesktopWallpaper.addWallpaper(wallpaperData);

  return 'success';
}
