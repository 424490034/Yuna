import { LogicFuncProps } from '../../../../router';
import { midjourneyImageAgent } from '../../../../../ai/aiImage/index';
import { MJImagineOptions } from '../../../../../ai/aiImage/midjourneyImage';

export type MJImagineRequest = MJImagineOptions;

export type MJImagineResponse = unknown;

type MJImagineProps = LogicFuncProps<MJImagineResponse, MJImagineRequest>;

// info imagine
export default async function (requestData: MJImagineProps) {
  const {
    requestBody: { body },
  } = requestData;

  return await midjourneyImageAgent.imagine(body);
}
