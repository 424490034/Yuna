import { errorLogger } from '../../../../logger';
import { LogicFuncProps } from '../../../router';
import { ShareFolderStore } from '../../../store/shareFolder/taskList';
import { ShareFolderExtendJson } from '../../../types/shareFolder/taskList';

export type EditExtendJsonRequest = {
  id: number;
  extendJson: ShareFolderExtendJson;
};

type EditTaskListProps = LogicFuncProps<void, EditExtendJsonRequest>;

export default async function (requestData: EditTaskListProps) {
  const {
    requestBody: {
      body: { ...rest },
    },
  } = requestData;

  try {
    const model = await ShareFolderStore.detail({ id: rest.id });

    if (!model) {
      throw '未查询到数据';
    }

    const extendJsonAll = model.extendJson ? JSON.parse(model.extendJson) : {};

    await ShareFolderStore.updateExtendJsonStatus(rest.id, {
      ...extendJsonAll,
      ...rest.extendJson,
    });

    return 'success';
  } catch (e) {
    errorLogger.error(e);
    throw '后台错误';
  }
}
