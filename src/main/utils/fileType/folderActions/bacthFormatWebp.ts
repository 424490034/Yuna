import path from 'path';
import {
  isExistFolder,
  isStatFolder,
  mkdirFolder,
  readDirectoryRecursivelySync,
} from '../../node/utils';
import { imageFormat } from '../../nodeServer/utils/format/imageFormat';

const types = ['.png', '.jpg', '.jpeg'];

export async function batchFormatWebp(folderPath: string) {
  const folderName = path.basename(folderPath);

  const dirPath = path.dirname(folderPath);

  const isHave = (await isExistFolder(folderPath)) && isStatFolder(folderPath);

  if (isHave) {
    const compressFolderName = path.join(dirPath, `format_webp_${folderName}`);

    await mkdirFolder(compressFolderName);

    const files = await readDirectoryRecursivelySync(folderPath, 0);

    // info 过滤出所有 符合规范 文件
    const filterFiles: string[] = files.filter(
      (file) => types.indexOf(path.extname(file)) !== -1
    );

    filterFiles.map((item) => {
      const fileName = path.basename(item, path.extname(item));

      imageFormat(item, path.join(compressFolderName, `${fileName}.webp`));
    });
  }
}
