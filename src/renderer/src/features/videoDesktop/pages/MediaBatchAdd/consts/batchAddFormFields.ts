import { AnimateTypeKeys } from '../../../consts/animateType';
import { MusicWallpaperTypeKeys } from '../../../consts/musicWallpaperType';
import { LocalDesktopKeys } from '../../../consts/videoDesktopType';
import { WallpaperTypeKeys } from '../../../consts/wallpaperType';

export enum BatchAddFormFields {
  Name = 'name',
  Type = 'type',
  WallpaperData = 'wallpaperData',
  Remark = 'remark',
  Tags = 'tags',

  WallpaperType = 'wallpaperType',
  AnimateType = 'animateType',
  ImageAnimateType = 'imageAnimateType',
  ImageAudioType = 'imageAudioType',
  ImageAudioPath = 'imageAudioPath',
  // info 添加同时是否创建合辑
  CreateWallpaperPlayList = 'createWallpaperPlayList',
  // info 创建合辑的名称
  WallpaperPlayListName = 'wallpaperPlayListName',

  // info 子表key
  WallpaperPath = 'wallpaperPath',
  WallpaperPreviewPath = 'wallpaperPreviewPath',
}
// info 批量壁纸独立参数
export type WallpaperDataValues = {
  [BatchAddFormFields.WallpaperPath]: string;
  [BatchAddFormFields.WallpaperPreviewPath]: string;
  [BatchAddFormFields.ImageAnimateType]?: string;
  [BatchAddFormFields.ImageAudioType]?: MusicWallpaperTypeKeys;
  [BatchAddFormFields.ImageAudioPath]?: string;
  [BatchAddFormFields.WallpaperType]: WallpaperTypeKeys;
  [BatchAddFormFields.AnimateType]?: AnimateTypeKeys;
};

// info 批量壁纸全局参数
export type BatchAddFormValues = {
  [BatchAddFormFields.Name]: string;
  [BatchAddFormFields.Type]: LocalDesktopKeys;
  [BatchAddFormFields.Remark]: string;
  [BatchAddFormFields.Tags]: string[];
  [BatchAddFormFields.WallpaperData]?: WallpaperDataValues[];

  [BatchAddFormFields.CreateWallpaperPlayList]: boolean;
  [BatchAddFormFields.WallpaperPlayListName]: string;
};
