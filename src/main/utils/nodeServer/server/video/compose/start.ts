import { LogicFuncProps } from '../../../router';
import { ComposeTask } from '../../../types/video/compose';
import { ComposeTaskListModel } from '../../../store/video/compose/taskList';
import { VideoTaskStatus } from '../../../types/video/taskStatus';
import { fluentComposeStart } from '../../../../node/fluentFfmpegCompose';

export type ComposeStartRequest = { id: string };
export type ComposeStartResponse = { uuid: string };

type StartProps = LogicFuncProps<ComposeStartResponse, ComposeStartRequest>;

export default async function (
  requestData: StartProps,
): Promise<ComposeStartResponse> {
  const {
    requestBody: { body },
  } = requestData;
  const id = body?.id;
  if (!id) throw '参数错误';

  const detail = (await ComposeTaskListModel.detail({ id })) as
    | ComposeTask
    | undefined;

  if (!detail) throw '未查询到任务';

  await ComposeTaskListModel.edit(id, { status: VideoTaskStatus.Formating });

  const { uuid } = fluentComposeStart({
    videoPath: detail.videoPath,
    audioPath: detail.audioPath,
    subtitlePath: detail.subtitlePath,
    mode: detail.mode,
    audioStart: detail.audioStart,
    audioEnd: detail.audioEnd,
    subtitleStyle: detail.subtitleStyle,
    fontSizeMode: detail.fontSizeMode,
    customFontSize: detail.customFontSize,
    exportPath: detail.exportPath,
    rename: detail.rename,
    taskId: id,
  });

  await ComposeTaskListModel.edit(id, { uuid });

  return { uuid };
}
