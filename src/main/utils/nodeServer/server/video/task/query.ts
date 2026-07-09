import { VideoFilterStatus } from '../../../../../../renderer/src/features/video/pages/VideoContent/consts/filterVideo';
import { LogicFuncProps } from '../../../router';
import { TaskListModel } from '../../../store/video/task/taskList';
import { VideoTask } from '../../../types/video';

export type QueryVideoTaskResponse = {
  list: VideoTask[];
  total: number;
};

export type QueryVideoTaskRequest = {
  status?: VideoFilterStatus;
};

type QueryVideoTaskListProps = LogicFuncProps<
  QueryVideoTaskResponse,
  QueryVideoTaskRequest
>;

export default async function (
  requestData: QueryVideoTaskListProps,
): Promise<QueryVideoTaskResponse> {
  const {
    requestBody: { body },
  } = requestData;

  const { status } = body;

  const list = await TaskListModel.queryFilterAll(status);

  return {
    list,
    total: list.length,
  };
}
