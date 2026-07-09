import { ShareFolderStore } from '../../../store/shareFolder/taskList';
import { TaskStatusKeys } from '../../../types/shareFolder/taskStatus';
import { closeStaticResource } from '../../../utils/staticResourceHost';

// info 暂停所有共享任务
export default async function () {
  const list = await ShareFolderStore.queryAll();

  await Promise.all(
    list.map(async (item) => {
      if (item.status === TaskStatusKeys.Open) {
        await ShareFolderStore.updateStatus(item.id, TaskStatusKeys.Stop);
        closeStaticResource(item.routePrefix);
      }
    }),
  );

  return 'success';
}
