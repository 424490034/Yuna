import { LogicFuncProps } from '../../../../router';
import { VideoTaskConfigModel } from '../../../../store/video/task/taskConfig';
import { VideoTaskConfig } from '../../../../types/video';

type DelVideoFormatProps = LogicFuncProps<
  VideoTaskConfig,
  Partial<VideoTaskConfig>
>;

export default async function (requestData: DelVideoFormatProps) {
  const {
    requestBody: { body },
  } = requestData;

  await VideoTaskConfigModel.update(body);

  return 'success';
}
