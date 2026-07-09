import { LogicFuncProps } from '../../../../router';
import { seedanceVideoAgent } from '../../../../../ai/aiVideo/index';
import { SeedanceGenerateOptions } from '../../../../../ai/aiVideo/seedanceVideo';

export type SeedanceGenerateRequest = SeedanceGenerateOptions;

export type SeedanceGenerateResponse = unknown;

type SeedanceGenerateProps = LogicFuncProps<
  SeedanceGenerateResponse,
  SeedanceGenerateRequest
>;

// info generateVideo
export default async function (requestData: SeedanceGenerateProps) {
  const {
    requestBody: { body },
  } = requestData;

  return await seedanceVideoAgent.generateVideo(body);
}
