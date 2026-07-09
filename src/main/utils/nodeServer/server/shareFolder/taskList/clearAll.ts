// info 移出所有任务
import { ShareFolderStore } from '../../../store/shareFolder/taskList';
import { TaskStatusKeys } from '../../../types/shareFolder/taskStatus';

// info 暂停所有共享任务
export default async function () {
  const list = await ShareFolderStore.queryAll();

  const isHaveOpen =
    list.filter((item) => item.status === TaskStatusKeys.Open).length !== 0;

  if (isHaveOpen) {
    throw '存在已开启任务';
  }

  ShareFolderStore.removeAll();

  return 'success';
}
