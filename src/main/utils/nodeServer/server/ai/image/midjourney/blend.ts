import { LogicFuncProps } from '../../../../router';
import { midjourneyImageAgent } from '../../../../../ai/aiImage/index';

export type MJBlendRequest = {
  base64Array: string[];
  dimensions?: 'SQUARE' | 'PORTRAIT' | 'LANDSCAPE';
};

export type MJBlendResponse = unknown;

type MJBlendProps = LogicFuncProps<MJBlendResponse, MJBlendRequest>;

// info blend
export default async function (requestData: MJBlendProps) {
  const {
    requestBody: { body },
  } = requestData;

  return await midjourneyImageAgent.blend(body.base64Array, body.dimensions);
}
