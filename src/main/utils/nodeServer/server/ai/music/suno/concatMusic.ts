import { LogicFuncProps } from '../../../../router';
import { sunoMusicAgent } from '../../../../../ai/aiMusic/index';

export type SunoConcatMusicRequest = {
  clipId: string;
};

export type SunoConcatMusicResponse = unknown;

type SunoConcatMusicProps = LogicFuncProps<
  SunoConcatMusicResponse,
  SunoConcatMusicRequest
>;

// info concatMusic
export default async function (requestData: SunoConcatMusicProps) {
  const {
    requestBody: {
      body: { clipId },
    },
  } = requestData;

  return await sunoMusicAgent.concatMusic(clipId);
}
