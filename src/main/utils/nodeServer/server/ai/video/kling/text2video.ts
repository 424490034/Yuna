import { LogicFuncProps } from '../../../../router';
import { klingVideoAgent } from '../../../../../ai/aiVideo/index';
import { KlingGenerateOptions } from '../../../../../ai/aiVideo/klingVideo';

export type KlingText2VideoRequest = KlingGenerateOptions;

export type KlingText2VideoResponse = unknown;

type KlingText2VideoProps = LogicFuncProps<
  KlingText2VideoResponse,
  KlingText2VideoRequest
>;

// info text2video
export default async function (requestData: KlingText2VideoProps) {
  const {
    requestBody: { body },
  } = requestData;

  return await klingVideoAgent.text2video(body);
}
