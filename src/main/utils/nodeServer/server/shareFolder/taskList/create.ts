import { errorLogger } from '../../../../logger';
import { LogicFuncProps } from '../../../router';
import { ShareFolderStore } from '../../../store/shareFolder/taskList';
import { ShareFolderRequest } from '../../../types/shareFolder/taskList';

export type CreateShareFolderRequest = ShareFolderRequest;

type CreateTaskListProps = LogicFuncProps<void, CreateShareFolderRequest>;

export default async function (requestData: CreateTaskListProps) {
  const {
    requestBody: {
      body: { ...rest },
    },
  } = requestData;

  try {
    await ShareFolderStore.add({
      ...rest,
    });

    return 'success';
  } catch (e) {
    errorLogger.error(e);
    throw '后台错误';
  }
}
