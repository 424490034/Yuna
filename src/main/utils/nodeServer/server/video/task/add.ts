import { LogicFuncProps } from '../../../router';
import { VideoTask } from '../../../types/video';
import { TaskListModel } from '../../../store/video/task/taskList';

export type VideoTaskRequest = Omit<VideoTask, 'id' | 'status' | 'statusDict'>;

type CreateProjectProps = LogicFuncProps<void, VideoTaskRequest[]>;

export default async function (requestData: CreateProjectProps) {
  const {
    requestBody: { body },
  } = requestData;

  if (!body) {
    throw 'error';
  }
  await TaskListModel.add(body);

  return 'success';
}
