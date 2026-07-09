import {
  ffmpegBackgroundVideoAndDynamicAudioMerge,
  FFmpegBackgroundVideoAndDynamicAudioMergeProps,
} from '../../../node/ffmpegMusicVideoMerge/videoAndDynamicAudioMerge';
import {
  ffmpegBackgroundVideoAndDynamicMusicMerge,
  FFmpegBackgroundVideoAndDynamicMusicMergeProps,
} from '../../../node/ffmpegMusicVideoMerge/videoAndDynamicMusicMerge';
import { LogicFuncProps } from '../../router';

export type ImageAndDynamicAudioMergeRequest =
  FFmpegBackgroundVideoAndDynamicMusicMergeProps;

type ImageAndDynamicAudioMergeProps = LogicFuncProps<
  void,
  ImageAndDynamicAudioMergeRequest
>;

export default async function (requestData: ImageAndDynamicAudioMergeProps) {
  const {
    requestBody: { body },
  } = requestData;

  if (body.subtitleSrc) {
    ffmpegBackgroundVideoAndDynamicMusicMerge(body);
  } else {
    ffmpegBackgroundVideoAndDynamicAudioMerge(
      body as FFmpegBackgroundVideoAndDynamicAudioMergeProps,
    );
  }

  return 'success';
}
