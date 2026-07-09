import { LogicFuncProps } from '../../../router';
import { TaskListModel } from '../../../store/video/task/taskList';
import { VideoTask } from '../../../types/video';

export type EditVideoTaskRequest = Omit<VideoTask, 'status' | 'statusDict'>;

type EditVideoFormatProps = LogicFuncProps<void, EditVideoTaskRequest>;

export default async function (requestData: EditVideoFormatProps) {
  const {
    requestBody: { body },
  } = requestData;

  if (body.id) {
    await TaskListModel.update(body.id, body);
    return 'success';
  }

  throw '未传入转码任务id';
}
