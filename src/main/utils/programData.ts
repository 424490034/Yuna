import {
  PROGRAM_DATA_CHILD_FOLDER_LIST,
  PROGRAM_PATH,
} from '../config/folderAssets';
import { isExistFolder, mkdirFolder } from './node/utils';

export async function createChildFolder() {
  // info 19 个子目录逐个 access 会在慢盘/安全软件环境叠加成数百毫秒：并发检查后再按需创建
  await Promise.all(
    PROGRAM_DATA_CHILD_FOLDER_LIST.map(async (item) => {
      const isHave = await isExistFolder(item);
      if (!isHave) {
        mkdirFolder(item);
      }
    }),
  );
}

export async function createProgramFolder() {
  const folderPath = PROGRAM_PATH;

  // info 检查静态资源文件夹
  const isHave = await isExistFolder(folderPath);

  if (!isHave) {
    // info 创建
    await mkdirFolder(folderPath);
  }
  await createChildFolder();
}
