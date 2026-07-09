import {
  FFmpegImagesToVideos,
  FFmpegImagesToVideosProps,
} from '../../../node/ffmpegMusicVideoMerge/imagesToVideo';
import { LogicFuncProps } from '../../router';

export type ImagesToVideoRequest = FFmpegImagesToVideosProps;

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

  FFmpegImagesToVideos(body);

  return 'success';
}
