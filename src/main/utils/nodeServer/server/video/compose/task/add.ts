import { LogicFuncProps } from '../../../../router';
import { ComposeTask } from '../../../../types/video/compose';
import { ComposeTaskListModel } from '../../../../store/video/compose/taskList';
import { VideoTaskStatus, VideoTaskStatusDict } from '../../../../types/video/taskStatus';

export type ComposeTaskRequest = Omit<ComposeTask, 'id' | 'status' | 'statusDict' | 'createTime' | 'updateTime'>;

type AddProps = LogicFuncProps<void, ComposeTaskRequest[]>;

export default async function (requestData: AddProps) {
  const {
    requestBody: { body },
  } = requestData;
  if (!body || body.length === 0) throw '参数为空';

  for (let i = 0; i < body.length; i++) {
    const element = body[i];
    await ComposeTaskListModel.add({
      ...element,
      id: ComposeTaskListModel.getId(),
      status: VideoTaskStatus.WaitFormat,
      statusDict: VideoTaskStatusDict[VideoTaskStatus.WaitFormat],
      createTime: +new Date(),
      updateTime: +new Date(),
    });
  }
  return 'success';
}

