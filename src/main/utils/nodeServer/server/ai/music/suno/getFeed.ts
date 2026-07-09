import { LogicFuncProps } from '../../../../router';
import { sunoMusicAgent } from '../../../../../ai/aiMusic/index';

export type SunoGetFeedRequest = Record<string, never>;

export type SunoGetFeedResponse = unknown;

type SunoGetFeedProps = LogicFuncProps<SunoGetFeedResponse, SunoGetFeedRequest>;

// info getFeed
export default async function (_requestData: SunoGetFeedProps) {
  return await sunoMusicAgent.getTaskFeed();
}
