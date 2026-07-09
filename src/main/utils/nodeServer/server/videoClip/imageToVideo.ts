import {
  FFmpegImageToVideo,
  FFmpegImageToVideoProps,
} from '../../../node/ffmpegMusicVideoMerge/imageToVideo';
import { LogicFuncProps } from '../../router';

export type ImagesToVideoRequest = FFmpegImageToVideoProps;

export type ImagesToVideoResponse = {
  videoPath: string;
};

type ImagesToVideoProps = LogicFuncProps<
  ImagesToVideoResponse,
  ImagesToVideoRequest
>;

export default async function (requestData: ImagesToVideoProps) {
  const {
    requestBody: { body },
  } = requestData;

  FFmpegImageToVideo(body);

  return 'success';
}
