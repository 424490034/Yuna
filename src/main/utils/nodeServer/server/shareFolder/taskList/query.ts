import { LogicFuncProps } from '../../../router';
import { ShareFolderStore } from '../../../store/shareFolder/taskList';
import { ShareFolderModel } from '../../../types/shareFolder/taskList';
import { TaskStatusKeys } from '../../../types/shareFolder/taskStatus';

export type QueryShareTaskResponse = {
  list: ShareFolderModel[];
  total: number;
};

export type QueryShareTaskRequest = {
  status?: TaskStatusKeys;
};

type QueryShareTaskListProps = LogicFuncProps<
  QueryShareTaskResponse,
  QueryShareTaskRequest
>;

export default async function (
  requestData: QueryShareTaskListProps,
): Promise<QueryShareTaskResponse> {
  const {
    requestBody: { body },
  } = requestData;

  const { status } = body;

  const list = await ShareFolderStore.queryAll(status);

  return {
    list,
    total: list.length,
  };
}
