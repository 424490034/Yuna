import { errorLogger } from '../../../../logger';
import { LogicFuncProps } from '../../../router';
import { ShareFolderStore } from '../../../store/shareFolder/taskList';
import { ShareFolderRequest } from '../../../types/shareFolder/taskList';

export type EditShareFolderRequest = {
  id: number;
  data: ShareFolderRequest;
};

type EditTaskListProps = LogicFuncProps<void, EditShareFolderRequest>;

export default async function (requestData: EditTaskListProps) {
  const {
    requestBody: {
      body: { ...rest },
    },
  } = requestData;

  try {
    await ShareFolderStore.update(rest.id, {
      ...rest.data,
    });

    return 'success';
  } catch (e) {
    errorLogger.error(e);
    throw '后台错误';
  }
}
