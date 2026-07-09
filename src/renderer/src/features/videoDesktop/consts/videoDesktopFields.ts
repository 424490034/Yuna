import { AnimateTypeKeys } from './animateType';
import { MusicWallpaperTypeKeys } from './musicWallpaperType';
import { LocalDesktopKeys } from './videoDesktopType';
import { WallpaperTypeKeys } from './wallpaperType';

export enum VideoDesktopFields {
  Name = 'name',
  Type = 'type',
  VideoData = 'videoData',
  ImageData = 'imageData',
  Remark = 'remark',
  Tags = 'tags',

  WallpaperType = 'wallpaperType',
  AnimateType = 'animateType',
  ImageAnimateType = 'imageAnimateType',
  ImageAudioType = 'imageAudioType',
  ImageAudioPath = 'imageAudioPath',

  // info 子表key
  VideoPath = 'videoPath',
  VideoPreviewPath = 'videoPreviewPath',
  ImagePath = 'imagePath',
}

export type VideoDesktopValueType = {
  [VideoDesktopFields.VideoPath]: string;
  [VideoDesktopFields.VideoPreviewPath]: string;
};

export type ImageDesktopValueType = {
  [VideoDesktopFields.VideoPath]: string;
  [VideoDesktopFields.VideoPreviewPath]: string;
};

export type VideoDesktopFormValues = {
  [VideoDesktopFields.Name]: string;
  [VideoDesktopFields.Type]: LocalDesktopKeys;
  [VideoDesktopFields.VideoData]?: VideoDesktopValueType;
  [VideoDesktopFields.ImageData]?: VideoDesktopValueType;
  [VideoDesktopFields.Remark]: string;
  [VideoDesktopFields.Tags]: string[];
  [VideoDesktopFields.WallpaperType]: WallpaperTypeKeys;

  [VideoDesktopFields.ImageAnimateType]?: AnimateTypeKeys;
  [VideoDesktopFields.ImageAudioType]?: MusicWallpaperTypeKeys;
  [VideoDesktopFields.ImageAudioPath]?: string;
  [VideoDesktopFields.AnimateType]?: AnimateTypeKeys;
};
