import { LogicFuncProps } from '../../../router';
import {
  enhanceImagePrompt,
  EnhanceImagePromptOptions,
  EnhancedImagePromptResult,
} from '../../../../ai';

export type AIImageEnhancePromptRequest = {
  input: string;
  options?: EnhanceImagePromptOptions;
};

export type AIImageEnhancePromptResponse = EnhancedImagePromptResult;

type AIImageEnhancePromptProps = LogicFuncProps<
  AIImageEnhancePromptResponse,
  AIImageEnhancePromptRequest
>;

export default async function (requestData: AIImageEnhancePromptProps) {
  const {
    requestBody: {
      body: { input, options },
    },
  } = requestData;

  return await enhanceImagePrompt(input, options);
}
