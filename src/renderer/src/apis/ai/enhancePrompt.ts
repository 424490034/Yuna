// info 图像/视频/音频 prompt 增强 API
// info 从旧的 apis/ai/message.ts 中分离，独立为增强 prompt 专用 API

import { useRequest } from '../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../consts/request';

// info 增强请求参数
export interface AIEnhancePromptRequest {
  input: string;
  options?: { language?: string };
}

// info 增强响应
export interface AIEnhancePromptResponse {
  prompt: string;
  tags?: string;
}

// info 图像 prompt 增强
export const useAIImageEnhancePrompt = () =>
  useRequest<AIEnhancePromptResponse, AIEnhancePromptRequest>(
    { url: NodeIPCServerUrl.AIImageEnhancePrompt, method: 'post' },
    { manual: true },
  );

// info 视频 prompt 增强
export const useAIVideoEnhancePrompt = () =>
  useRequest<AIEnhancePromptResponse, AIEnhancePromptRequest>(
    { url: NodeIPCServerUrl.AIVideoEnhancePrompt, method: 'post' },
    { manual: true },
  );

// info 音频 prompt 增强
export const useAIAudioEnhancePrompt = () =>
  useRequest<AIEnhancePromptResponse, AIEnhancePromptRequest>(
    { url: NodeIPCServerUrl.AIAudioEnhancePrompt, method: 'post' },
    { manual: true },
  );