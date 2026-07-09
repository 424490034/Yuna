import {
  FFmpegVideoChangeAudio,
  FFmpegVideoChangeAudioProps,
} from '../../../node/ffmpegMusicVideoMerge/videoChangeAudio';
import { LogicFuncProps } from '../../router';

export type ImagesToVideoRequest = FFmpegVideoChangeAudioProps;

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

  FFmpegVideoChangeAudio(body);

  return 'success';
}
