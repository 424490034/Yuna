import {
  PROGRAM_DATA_CHILD_FOLDER_LIST,
  PROGRAM_PATH,
} from '../config/folderAssets';
import { isExistFolder, mkdirFolder } from './node/utils';

export async function createChildFolder() {
  for (let index = 0; index < PROGRAM_DATA_CHILD_FOLDER_LIST.length; index++) {
    const item = PROGRAM_DATA_CHILD_FOLDER_LIST[index];
    // info 检查静态资源文件夹
    const isHave = await isExistFolder(item);

    if (!isHave) {
      // info 创建
      mkdirFolder(item);
    }
  }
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
