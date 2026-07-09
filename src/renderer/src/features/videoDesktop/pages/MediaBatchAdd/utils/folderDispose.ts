import { DesktopImagesType } from '../../../../../consts/images';
import { DesktopVideoType } from '../../../../../consts/video';

type FolderDisposeFormatReturn = {
  images: string[];
  videos: string[];
};

export function folderDisposeFormat(
  files: string[]
): FolderDisposeFormatReturn {
  return files.reduce(
    (
      acc: {
        images: string[];
        videos: string[];
      },
      cur: string
    ) => {
      const name = cur;

      const type = name.slice(name.lastIndexOf('.'));
      const videoResult = DesktopVideoType.findIndex((item) => item === type);

      const imageResult = DesktopImagesType.findIndex((item) => item === type);

      if (videoResult >= 0) {
        return {
          videos: [...acc.videos, cur],
          images: acc.images,
        };
      }

      if (imageResult >= 0) {
        return {
          videos: acc.videos,
          images: [...acc.images, cur],
        };
      }

      return acc;
    },
    {
      images: [],
      videos: [],
    }
  );
}
