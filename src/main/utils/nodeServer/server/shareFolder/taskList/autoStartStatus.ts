// info 修改自动开启共享状态
import { errorLogger } from '../../../../logger';
import { LogicFuncProps } from '../../../router';
import { ShareFolderStore } from '../../../store/shareFolder/taskList';

export type EditShareFolderAutoStartStatusRequest = {
  id: number;
  autoStart: 0 | 1;
};

type EditTaskListProps = LogicFuncProps<
  void,
  EditShareFolderAutoStartStatusRequest
>;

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

    await ShareFolderStore.updateAutoStatus(rest.id, rest.autoStart);

    return 'success';
  } catch (e) {
    errorLogger.error(e);
    throw '后台错误';
  }
}
