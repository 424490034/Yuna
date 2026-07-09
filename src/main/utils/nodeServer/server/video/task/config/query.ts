import { VideoTaskConfigModel } from '../../../../store/video/task/taskConfig';
import { VideoTaskConfig } from '../../../../types/video';

export default async function (): Promise<VideoTaskConfig> {
  const data = await VideoTaskConfigModel.query();

  return data;
}
