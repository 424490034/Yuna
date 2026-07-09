import {
  FFmpegImageAndDynamicAudioMergeProps,
  ffmpegImageAndDynamicAudioMerge,
} from '../../../node/ffmpegMusicVideoMerge/imageAndDynamicAudioMerge';
import { LogicFuncProps } from '../../router';

export type ImageAndDynamicAudioMergeRequest =
  FFmpegImageAndDynamicAudioMergeProps;

type ImageAndDynamicAudioMergeProps = LogicFuncProps<
  void,
  ImageAndDynamicAudioMergeRequest
>;

export default async function (requestData: ImageAndDynamicAudioMergeProps) {
  const {
    requestBody: { body },
  } = requestData;

  ffmpegImageAndDynamicAudioMerge(body);

  return 'success';
}
