import { LogicFuncProps } from '../../../../router';
import { aiVideoAgent } from '../../../../../ai/aiVideo/index';
import {
  GenerateVideoOptions,
  VideoGenerationResult,
} from '../../../../../ai/aiVideo/gptVideo';

export type SoraGenerateRequest = {
  prompt: string;
  options?: Partial<GenerateVideoOptions>;
};

export type SoraGenerateResponse = string | VideoGenerationResult;

type SoraGenerateProps = LogicFuncProps<
  SoraGenerateResponse,
  SoraGenerateRequest
>;

// info generateVideo
export default async function (requestData: SoraGenerateProps) {
  const {
    requestBody: {
      body: { prompt, options },
    },
  } = requestData;

  const finalOptions: GenerateVideoOptions = {
    model: 'sora-2', // Default
    ...options,
  };

  return await aiVideoAgent.generateVideo(prompt, finalOptions);
}
