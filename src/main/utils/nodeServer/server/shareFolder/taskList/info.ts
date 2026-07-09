import { LogicFuncProps } from '../../../router';
import { ShareFolderStore } from '../../../store/shareFolder/taskList';
import { ShareFolderModel } from '../../../types/shareFolder/taskList';

export type QueryShareTaskInfoResponse = ShareFolderModel;

export type QueryShareTaskInfoRequest = {
  id: number;
};

type QueryShareTaskListProps = LogicFuncProps<
  QueryShareTaskInfoResponse,
  QueryShareTaskInfoRequest
>;

export default async function (
  requestData: QueryShareTaskListProps,
): Promise<QueryShareTaskInfoResponse> {
  const {
    requestBody: { body },
  } = requestData;

  const model = await ShareFolderStore.detail(body);
  if (model) {
    return model;
  } else {
    throw '未查询到数据';
  }
}
