import { LogicFuncProps } from '../../../../router';
import { sunoMusicAgent } from '../../../../../ai/aiMusic/index';

export type SunoUploadAudioRequest = {
  url: string;
};

export type SunoUploadAudioResponse = unknown;

type SunoUploadAudioProps = LogicFuncProps<
  SunoUploadAudioResponse,
  SunoUploadAudioRequest
>;

// info uploadAudio
export default async function (requestData: SunoUploadAudioProps) {
  const {
    requestBody: {
      body: { url },
    },
  } = requestData;

  return await sunoMusicAgent.uploadAudio(url);
}
