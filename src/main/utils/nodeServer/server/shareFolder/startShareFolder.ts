// info 启动指定共享文件夹
import { errorLogger } from '../../../logger';
import { LogicFuncProps } from '../../publicRouter';
import { ShareFolderStore } from '../../store/shareFolder/taskList';
import { ShareFolderExtendJson } from '../../types/shareFolder/taskList';
import { TaskStatusKeys } from '../../types/shareFolder/taskStatus';
import { OperateFolderType } from '../../types/shareFolder/taskType';
import { dynamicCreateDownloadRouter } from '../../utils/staticResourceHost';

export type StartShareFolderRequest = {
  id: number;
};

type StartShareFolderProps = LogicFuncProps<void, StartShareFolderRequest>;

export default async function (requestData: StartShareFolderProps) {
  const {
    requestBody: {
      body: { id },
    },
  } = requestData;

  try {
    // info 查询当前记录
    const model = await ShareFolderStore.detail({ id });

    if (!model) {
      throw '未查询到数据';
    }

    // info 如果已经是开启状态则直接返回
    if (model.status === TaskStatusKeys.Open) {
      return 'already running';
    }

    // info 更新状态为开启
    await ShareFolderStore.updateStatus(id, TaskStatusKeys.Open);

    // info 解析扩展配置
    const extendData = (
      model.extendJson ? JSON.parse(model.extendJson) : {}
    ) as ShareFolderExtendJson;

    // info 创建下载路由
    dynamicCreateDownloadRouter({
      absolutePath: model.sharePath,
      routePrefix: model.routePrefix,
      isMessage: false,
      openFolder:
        model.fileType === OperateFolderType.File
          ? false
          : model.openFolderListen === 0,
      openOperate:
        model.fileType === OperateFolderType.File
          ? false
          : extendData.openUserOperate === 1,
      openClipboard:
        model.fileType === OperateFolderType.File
          ? false
          : extendData.openClipboard === 1,
    });

    return 'success';
  } catch (e) {
    errorLogger.error(e);
    throw '后台错误';
  }
}
