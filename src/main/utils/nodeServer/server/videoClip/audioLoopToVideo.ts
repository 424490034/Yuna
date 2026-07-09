import {
  FFmpegAudioLoopToChange,
  FFmpegAudioLoopToChangeVideoProps,
} from '../../../node/ffmpegMusicVideoMerge/audioLoopToChangeVideo';
import { LogicFuncProps } from '../../router';

export type ImagesToVideoRequest = FFmpegAudioLoopToChangeVideoProps;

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

  FFmpegAudioLoopToChange(body);

  return 'success';
}
