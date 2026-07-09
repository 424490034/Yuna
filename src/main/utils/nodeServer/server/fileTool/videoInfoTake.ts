// info 视频文件详情获取
import { isExistFile } from '../../../node/utils';
import { getVideoFileInfo, VideoFileInfo } from '../../../node/videoInfoGet';
import { LogicFuncProps } from '../../router';

export type VideoInfoTakeRequest = {
  filePath: string; // info 文件路径
  needCover?: boolean;
};

export type VideoInfoTakeResponse = VideoFileInfo;

type VideoInfoTakeProps = LogicFuncProps<
  VideoInfoTakeResponse,
  VideoInfoTakeRequest
>;

export default async function (requestData: VideoInfoTakeProps) {
  const {
    requestBody: { body },
  } = requestData;

  const { filePath, needCover } = body;

  const isHave = isExistFile(filePath);

  if (!isHave) {
    throw '视频文件不存在';
  }

  const info = await getVideoFileInfo(filePath, needCover);

  return info;
}
