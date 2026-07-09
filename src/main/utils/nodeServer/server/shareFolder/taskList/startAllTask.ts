// info 开启所有共享任务
import { isExistFolder } from '../../../../node/utils';
import { ShareFolderStore } from '../../../store/shareFolder/taskList';
import { ShareFolderExtendJson } from '../../../types/shareFolder/taskList';
import { TaskStatusKeys } from '../../../types/shareFolder/taskStatus';
import { OperateFolderType } from '../../../types/shareFolder/taskType';
import { dynamicCreateDownloadRouter } from '../../../utils/staticResourceHost';

export default async function () {
  const list = await ShareFolderStore.queryAll();

  await Promise.all(
    list.map(async (item) => {
      // 应用重启时需重新注册所有非终止状态任务的路由（Open/Wait/Stop）
      // Open 状态表示已开启但因重启路由丢失，Stop/Wait 表示需要启动
      if (
        item.status === TaskStatusKeys.Wait ||
        item.status === TaskStatusKeys.Stop ||
        item.status === TaskStatusKeys.Open
      ) {
        const isHave = await isExistFolder(item.sharePath);
        if (isHave) {
          await ShareFolderStore.updateStatus(item.id, TaskStatusKeys.Open);
          const extendData = (
            item.extendJson ? JSON.parse(item.extendJson) : {}
          ) as ShareFolderExtendJson;
          dynamicCreateDownloadRouter({
            absolutePath: item.sharePath,
            routePrefix: item.routePrefix,
            isMessage: false,
            openFolder:
              item.fileType === OperateFolderType.File
                ? false
                : item.openFolderListen === 0,
            openOperate:
              item.fileType === OperateFolderType.File
                ? false
                : extendData.openUserOperate === 1,
            openClipboard:
              item.fileType === OperateFolderType.File
                ? false
                : extendData.openClipboard === 1,
          });
        }
      }
    }),
  );

  return 'success';
}
