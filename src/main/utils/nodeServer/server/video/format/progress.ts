import { FormatMusicType } from '../../../../../../renderer/src/consts/video';
import { NodeIPCServerUrl } from '../../../consts/router';
import { SocketFuncProps } from '../../../router';
import { FormatControlModel } from '../../../store/video/format/formatControl';
import { TaskListModel } from '../../../store/video/task/taskList';
import { VideoTaskStatus } from '../../../types/video/taskStatus';

export type TaskSocketRequest = {
  id: string;
};

type TaskSocketFuncProps = SocketFuncProps<TaskSocketRequest, void>;

export default async function (requestData: TaskSocketFuncProps) {
  const { socket, requestBody } = requestData;

  const { id } = requestBody;

  // info 任务表拿取详情数据 - 不存在则报错
  const taskDetail = await TaskListModel.detail({ id });

  if (taskDetail && taskDetail.status === VideoTaskStatus.Formating) {
    let timer: NodeJS.Timeout | undefined;

    const postTaskFormatProgress = async () => {
      // info 每次实时拿取 防止数据延时
      const progress = FormatControlModel.getFormatProgress(id);
      const taskInfo = await TaskListModel.detail({ id });

      const isMusic = FormatMusicType.indexOf(taskDetail.formatType) !== -1;

      socket.emit(NodeIPCServerUrl.VideoFormatProgress, {
        id, // info 任务id
        progress, // info 进度条
        needRefresh: isMusic || progress >= 95, // info 是否需要刷新列表数据
      });
      // info 判断是否需要进行下次轮询
      if (
        progress < 100 &&
        taskInfo &&
        taskInfo.status === VideoTaskStatus.Formating
      ) {
        timer = setTimeout(() => {
          postTaskFormatProgress();
        }, 500);
      } else {
        // info 清理定时器 判断全局配置 是否进行自动转码
        clearTimeout(timer);
        timer = undefined;

        // info 通知列表进行刷新
        socket.emit(NodeIPCServerUrl.VideoFormatProgress, {
          id, // info 任务id
          progress: 100, // info 进度条
          needRefresh: true, // info 是否需要刷新列表数据
        });
      }
    };

    postTaskFormatProgress();
  } else {
    throw '未查询到指定转码任务';
  }
}
