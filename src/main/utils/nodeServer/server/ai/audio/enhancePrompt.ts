import { LogicFuncProps } from '../../../router';
import {
  enhanceAudioPrompt,
  EnhanceAudioPromptOptions,
  EnhancedAudioPromptResult,
} from '../../../../ai';

export type AIAudioEnhancePromptRequest = {
  input: string;
  options?: EnhanceAudioPromptOptions;
};

export type AIAudioEnhancePromptResponse = EnhancedAudioPromptResult;

type AIAudioEnhancePromptProps = LogicFuncProps<
  AIAudioEnhancePromptResponse,
  AIAudioEnhancePromptRequest
>;

export default async function (requestData: AIAudioEnhancePromptProps) {
  const {
    requestBody: {
      body: { input, options },
    },
  } = requestData;

  return await enhanceAudioPrompt(input, options);
}
