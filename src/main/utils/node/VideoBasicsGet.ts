// info 文件基本信息获取
import path from 'path';
import {
  CoverImagesType,
  CoverMusicType,
  CoverVideoType,
} from '../nodeServer/consts/file';
import { VideoTypes } from '../../../renderer/src/consts/video';
import { ImageTypes } from '../../../renderer/src/consts/images';
import { videoGetInitCover } from './fluentFfmpegFormat';
import { IMAGE_AND_VIDEO_SCREENSHOT_PATH } from '../../config/folderAssets';
import { imageCover } from './musicCover';

export type BasicsVideoFileInfo = {
  path: string;
  previewCover?: string;
};

async function getPreviewImage(filePath: string): Promise<string | undefined> {
  let previewCover: string | undefined;
  // info 缓存封面获取
  const ext = path.extname(filePath);

  if (CoverMusicType.indexOf(ext as VideoTypes) !== -1) {
    previewCover = await imageCover(filePath, IMAGE_AND_VIDEO_SCREENSHOT_PATH);
  } else if (CoverVideoType.indexOf(ext as VideoTypes) !== -1) {
    const { filePath: previewImage } = await videoGetInitCover(
      filePath,
      '500x500',
      IMAGE_AND_VIDEO_SCREENSHOT_PATH
    );

    previewCover = previewImage;
  } else if (CoverImagesType.indexOf(ext as ImageTypes) !== -1) {
    previewCover = filePath;
  }

  return previewCover;
}

// info 获取视频文件的基本信息
export const getBasicsFileInfo = async (
  filePath: string,
  needCover?: boolean
): Promise<BasicsVideoFileInfo> => {
  let previewCover: string | undefined;

  if (needCover) {
    previewCover = await getPreviewImage(filePath);
  }

  const data = {
    path: filePath,

    previewCover,
  } as unknown as BasicsVideoFileInfo;

  return data;
};
