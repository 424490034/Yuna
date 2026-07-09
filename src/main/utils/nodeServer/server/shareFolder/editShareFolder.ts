// info 编辑共享文件夹配置
import { errorLogger } from '../../../logger';
import { LogicFuncProps } from '../../publicRouter';
import { ShareFolderStore } from '../../store/shareFolder/taskList';
import { ShareFolderRequest } from '../../types/shareFolder/taskList';

export type EditShareFolderPublicRequest = {
  id: number;
  data: ShareFolderRequest;
};

type EditShareFolderPublicProps = LogicFuncProps<
  void,
  EditShareFolderPublicRequest
>;

export default async function (requestData: EditShareFolderPublicProps) {
  const {
    requestBody: {
      body: { ...rest },
    },
  } = requestData;

  try {
    // info 校验记录是否存在
    const model = await ShareFolderStore.detail({ id: rest.id });

    if (!model) {
      throw '未查询到数据';
    }

    // info 更新共享文件夹配置
    await ShareFolderStore.update(rest.id, {
      ...rest.data,
    });

    return 'success';
  } catch (e) {
    errorLogger.error(e);
    throw '后台错误';
  }
}
