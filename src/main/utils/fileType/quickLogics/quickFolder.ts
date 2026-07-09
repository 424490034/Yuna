import { SystemFileKeys } from '../../../consts/fileType/type';
import { isExistFolder, isStatFolder } from '../../node/utils';
import { QuickOpenListModel } from '../../nodeServer/store/systemFile/quickOpenList';
import { projectPathVerify } from '../projectFile';

export async function quickProject(filePath: string) {
  // info 检查路径是否存在
  const isHave = (await isExistFolder(filePath)) as boolean;

  // info 判断是否为文件夹
  const isFolder = isStatFolder(filePath);

  if (isFolder) {
    // info 进行项目路径比对
    const projectType = await projectPathVerify(filePath);

    if (projectType) {
      // info 进行数据埋点
      QuickOpenListModel.add(projectType);
      return projectType;
    }

    // info 默认返回非空文件夹
    const folderInitReturn = {
      type: SystemFileKeys.Folder,
      path: filePath,
      isHave,
    };
    // info 进行数据埋点
    QuickOpenListModel.add(folderInitReturn);
    return folderInitReturn;
  }
}
