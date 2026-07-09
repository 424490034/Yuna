// info 获取运行中的共享文件夹列表
import { LogicFuncProps } from '../../publicRouter';
import { ShareFolderStore } from '../../store/shareFolder/taskList';
import { ShareFolderModel } from '../../types/shareFolder/taskList';
import { TaskStatusKeys } from '../../types/shareFolder/taskStatus';

export type RunningListShareFolderResponse = {
  list: ShareFolderModel[];
  total: number;
};

type RunningListShareFolderProps = LogicFuncProps<
  RunningListShareFolderResponse,
  void
>;

export default async function (
  _requestData?: RunningListShareFolderProps,
): Promise<RunningListShareFolderResponse> {
  // info 仅查询状态为OPEN的共享文件夹
  const list = await ShareFolderStore.queryAll(TaskStatusKeys.Open);

  return {
    list,
    total: list.length,
  };
}
