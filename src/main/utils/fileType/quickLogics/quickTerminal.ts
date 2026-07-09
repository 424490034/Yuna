import { SystemFileKeys } from '../../../consts/fileType/type';
import { isExistFolder } from '../../node/utils';
import { QuickOpenListModel } from '../../nodeServer/store/systemFile/quickOpenList';

export async function quickTerminal(filePath: string) {
  // info 检查路径是否存在
  const isHave = (await isExistFolder(filePath)) as boolean;

  // info 默认返回非空文件夹
  const emptyFolderInitReturn = {
    type: SystemFileKeys.Terminal,
    path: filePath,
    isHave,
  };

  // info 进行数据埋点
  QuickOpenListModel.add(emptyFolderInitReturn);
  return emptyFolderInitReturn;
}
