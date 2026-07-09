import { LogicFuncProps } from '../../../../router';
import { sunoMusicAgent } from '../../../../../ai/aiMusic/index';
import { SunoGenerateLyricsOptions } from '../../../../../ai/aiMusic/sunoMusic';

export type SunoGenerateLyricsRequest = SunoGenerateLyricsOptions;

export type SunoGenerateLyricsResponse = unknown;

type SunoGenerateLyricsProps = LogicFuncProps<
  SunoGenerateLyricsResponse,
  SunoGenerateLyricsRequest
>;

// info generateLyrics
export default async function (requestData: SunoGenerateLyricsProps) {
  const {
    requestBody: { body },
  } = requestData;

  return await sunoMusicAgent.generateLyrics(body);
}
