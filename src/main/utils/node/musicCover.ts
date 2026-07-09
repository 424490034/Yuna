import { v4 as uuidV4 } from 'uuid';
import path from 'path';
import fs from 'fs';
import { IMAGE_AND_VIDEO_SCREENSHOT_PATH } from '../../config/folderAssets';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { loadMusicMetadata } = require('music-metadata');

export async function imageCover(
  filePath: string,
  folderPath = IMAGE_AND_VIDEO_SCREENSHOT_PATH
) {
  try {
    const mm = await loadMusicMetadata();
    const name = uuidV4().replaceAll('-', '');
    const coverImage = `${name}.jpg`;
    const metadata = await mm.parseFile(filePath);
    const picture = metadata.common.picture;

    if (picture && picture.length > 0) {
      const cover = picture[0];
      const coverPath = path.join(folderPath, coverImage);

      // 写入封面图片
      fs.writeFileSync(coverPath, Buffer.from(cover.data));
      return coverPath;
    }
  } catch (_err) {
    return undefined; // 错误情况
  }
}
