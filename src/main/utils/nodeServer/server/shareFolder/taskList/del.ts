import { errorLogger } from '../../../../logger';
import { LogicFuncProps } from '../../../router';
import { ShareFolderStore } from '../../../store/shareFolder/taskList';
import { ShareFolderModel } from '../../../types/shareFolder/taskList';

export type DelShareFolderRequest = {
  id: number;
};

export type DelShareFolderResponse = ShareFolderModel;

type DelTaskListProps = LogicFuncProps<
  DelShareFolderResponse,
  DelShareFolderRequest
>;

export default async function (requestData: DelTaskListProps) {
  const {
    requestBody: {
      body: { ...rest },
    },
  } = requestData;

  try {
    await ShareFolderStore.remove(rest.id);

    return 'success';
  } catch (e) {
    errorLogger.error(e);
    throw '后台错误';
  }
}
