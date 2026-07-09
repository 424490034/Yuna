import { LogicFuncProps } from '../../../router';
import {
  enhanceVideoPrompt,
  EnhanceVideoPromptOptions,
  EnhancedVideoPromptResult,
} from '../../../../ai';

export type AIVideoEnhancePromptRequest = {
  input: string;
  options?: EnhanceVideoPromptOptions;
};

export type AIVideoEnhancePromptResponse = EnhancedVideoPromptResult;

type AIVideoEnhancePromptProps = LogicFuncProps<
  AIVideoEnhancePromptResponse,
  AIVideoEnhancePromptRequest
>;

export default async function (requestData: AIVideoEnhancePromptProps) {
  const {
    requestBody: {
      body: { input, options },
    },
  } = requestData;

  return await enhanceVideoPrompt(input, options);
}
