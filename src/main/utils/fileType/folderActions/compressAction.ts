import path from 'path';
import {
  isExistFolder,
  isStatFolder,
  mkdirFolder,
  readDirectoryRecursivelySync,
} from '../../node/utils';
import {
  jpegImageZip,
  pngImageZip,
} from '../../nodeServer/utils/compress/image';

const types = ['.png', '.jpg', '.jpeg'];

export async function folderCompressAction(folderPath: string) {
  const folderName = path.basename(folderPath);

  const dirPath = path.dirname(folderPath);

  const isHave = (await isExistFolder(folderPath)) && isStatFolder(folderPath);

  if (isHave) {
    const compressFolderName = path.join(dirPath, `compress_${folderName}`);

    await mkdirFolder(compressFolderName);

    const files = await readDirectoryRecursivelySync(folderPath, 0);

    // info 过滤出所有 符合规范 文件
    const filterFiles: string[] = files.filter(
      (file) => types.indexOf(path.extname(file)) !== -1
    );

    filterFiles.map((item) => {
      const fileName = path.basename(item);

      if (item.indexOf('.png') !== -1) {
        pngImageZip(item, path.join(compressFolderName, fileName));
      } else if (item.indexOf('.jpg') !== -1 || item.indexOf('.png') !== -1) {
        jpegImageZip(item, path.join(compressFolderName, fileName));
      }
    });
  }
}
