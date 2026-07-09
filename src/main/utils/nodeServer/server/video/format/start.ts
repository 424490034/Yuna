// info 视频转换相关后台
import { LogicFuncProps } from '../../../router';
import { FormatControlModel } from '../../../store/video/format/formatControl';
import { VideoTaskConfigModel } from '../../../store/video/task/taskConfig';
import { startVideoFormat } from '../../../utils/format';

export type VideoFormatStart = {
  id: string;
};

type CreateProjectProps = LogicFuncProps<void, VideoFormatStart>;

export default async function (requestData: CreateProjectProps) {
  const {
    requestBody: { body },
  } = requestData;

  const { id } = body;
  if (id) {
    // info 检查是否已经存在转换视频
    const config = await VideoTaskConfigModel.query();

    const isFormat = await FormatControlModel.queryIsFormat();

    if (!isFormat && !config.formating) {
      await startVideoFormat(id);
    }
  }
  return body;
}
