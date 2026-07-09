import { LogicFuncProps } from '../../../router';
import { AIAudioAgent, TTSOptions } from '../../../../aiAudio';

export type AIAudioTTSRequest = {
  text: string;
} & TTSOptions;

export type AIAudioTTSResponse = {
  filePath: string;
};

type AIAudioTTSProps = LogicFuncProps<AIAudioTTSResponse, AIAudioTTSRequest>;

// info AI 语音合成
export default async function (requestData: AIAudioTTSProps) {
  const {
    requestBody: { body },
  } = requestData;

  const { text, ...options } = body;
  const filePath = await AIAudioAgent.getInstance().textToSpeech(text, options);

  return {
    filePath,
  };
}
