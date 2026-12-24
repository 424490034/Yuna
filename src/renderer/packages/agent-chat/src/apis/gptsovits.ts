// info GPT-SoVITS 本地语音合成接口
// info 统一经 nodeServer 动作端点转发到主进程

import type {
  GptSovitsActionRequest,
  GptSovitsActionResponse,
} from '../vendor/shared/ide/gptsovits';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';
import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';

/** 调用 GPT-SoVITS 动作（手动触发） */
export const useGptSovitsAction = () =>
  useRequest<GptSovitsActionResponse, GptSovitsActionRequest>(
    { url: NodeIPCServerUrl.GptSovitsAction, method: 'post' },
    { manual: true },
  );
