import { LogicFuncProps } from '../../../router';
import { TaskListModel } from '../../../store/video/task/taskList';

type DelVideoFormatProps = LogicFuncProps<
  void,
  {
    id: string;
  }
>;

export default async function (requestData: DelVideoFormatProps) {
  const {
    requestBody: { body },
  } = requestData;

  if (!body.id) {
    throw '请传入任务id';
    return;
  }
  await TaskListModel.remove(body.id);

  return 'success';
}
