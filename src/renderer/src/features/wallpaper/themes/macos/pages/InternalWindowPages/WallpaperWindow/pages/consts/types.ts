export type DesktopWallpaperModel = {
  id: number;
  name: string;
  type?: string;
  remark?: string;
  wallpaperType: string;
  videoPath?: string;
  videoPreviewPath?: string;
  tags: string;
  imagePath?: string;
  animateType?: string;
  imageAnimateType?: string;
  imageAudioType?: string;
  imageAudioPath?: string;
};

export type PlayListItem = {
  id: number | string;
  name: string;
  wallpapers?: DesktopWallpaperModel[];
};
