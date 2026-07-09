// info 新增共享文件夹
import { errorLogger } from '../../../logger';
import { LogicFuncProps } from '../../publicRouter';
import { ShareFolderStore } from '../../store/shareFolder/taskList';
import { ShareFolderRequest } from '../../types/shareFolder/taskList';

export type AddShareFolderPublicRequest = ShareFolderRequest;

type AddShareFolderPublicProps = LogicFuncProps<
  void,
  AddShareFolderPublicRequest
>;

export default async function (requestData: AddShareFolderPublicProps) {
  const {
    requestBody: {
      body: { ...rest },
    },
  } = requestData;

  try {
    // info 新增共享文件夹记录
    await ShareFolderStore.add({
      ...rest,
    });

    return 'success';
  } catch (e) {
    errorLogger.error(e);
    throw '后台错误';
  }
}
