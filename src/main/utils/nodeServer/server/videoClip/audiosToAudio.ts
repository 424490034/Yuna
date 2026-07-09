import {
  AudioMergeProps,
  mergeAudios,
} from '../../../node/ffmpegMusicVideoMerge/audioMergeToAudio';
import { LogicFuncProps } from '../../router';

export type AudiosToAudioRequest = AudioMergeProps;

export type AudiosToAudioResponse = {
  videoPath: string;
};

type AudiosToAudioProps = LogicFuncProps<
  AudiosToAudioResponse,
  AudiosToAudioRequest
>;

export default async function (requestData: AudiosToAudioProps) {
  const {
    requestBody: { body },
  } = requestData;

  mergeAudios(body);

  return 'success';
}
