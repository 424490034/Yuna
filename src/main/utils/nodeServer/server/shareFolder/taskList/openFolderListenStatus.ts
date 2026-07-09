// info 修改文件夹监听共享状态
import { errorLogger } from '../../../../logger';
import { LogicFuncProps } from '../../../router';
import { ShareFolderStore } from '../../../store/shareFolder/taskList';

export type EditShareFolderOpenFolderListenStatusRequest = {
  id: number;
  openFolderListen: 0 | 1;
};

type EditTaskListProps = LogicFuncProps<
  void,
  EditShareFolderOpenFolderListenStatusRequest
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

    await ShareFolderStore.updateFolderListenStatus(
      rest.id,
      rest.openFolderListen,
    );

    return 'success';
  } catch (e) {
    errorLogger.error(e);
    throw '后台错误';
  }
}
