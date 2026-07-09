import { LogicFuncProps } from '../../../../router';
import { sunoMusicAgent } from '../../../../../ai/aiMusic/index';
import { SunoGenerateMusicOptions } from '../../../../../ai/aiMusic/sunoMusic';

export type SunoGenerateMusicRequest = SunoGenerateMusicOptions;

export type SunoGenerateMusicResponse = unknown;

type SunoGenerateMusicProps = LogicFuncProps<
  SunoGenerateMusicResponse,
  SunoGenerateMusicRequest
>;

// info generateMusic
export default async function (requestData: SunoGenerateMusicProps) {
  const {
    requestBody: { body },
  } = requestData;

  return await sunoMusicAgent.generateMusic(body);
}
