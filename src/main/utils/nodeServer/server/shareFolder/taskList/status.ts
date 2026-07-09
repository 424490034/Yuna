import { errorLogger } from '../../../../logger';
import { LogicFuncProps } from '../../../router';
import { ShareFolderStore } from '../../../store/shareFolder/taskList';
import { ShareFolderExtendJson } from '../../../types/shareFolder/taskList';
import { TaskStatusKeys } from '../../../types/shareFolder/taskStatus';
import { OperateFolderType } from '../../../types/shareFolder/taskType';
import {
  closeStaticResource,
  dynamicCreateDownloadRouter,
} from '../../../utils/staticResourceHost';

export type EditShareFolderStatusRequest = {
  id: number;
  status: TaskStatusKeys;
};

type EditTaskListProps = LogicFuncProps<void, EditShareFolderStatusRequest>;

export default async function (requestData: EditTaskListProps) {
  const {
    requestBody: {
      body: { ...rest },
    },
  } = requestData;

  try {
    await ShareFolderStore.updateStatus(rest.id, rest.status);
    const model = await ShareFolderStore.detail({ id: rest.id });

    if (!model) {
      throw '未查询到数据';
    }

    if (rest.status === TaskStatusKeys.Open) {
      const extendData = (
        model.extendJson ? JSON.parse(model.extendJson) : {}
      ) as ShareFolderExtendJson;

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
    } else {
      closeStaticResource(model.routePrefix);
    }
    return 'success';
  } catch (e) {
    errorLogger.error(e);
    throw '后台错误';
  }
}
