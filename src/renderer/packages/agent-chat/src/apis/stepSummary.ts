/** stepSummary — 工具步一行摘要请求（nodeServer POST 通道）。 */

import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';

/** 请求体 */
export interface StepSummaryBody {
  /** 步骤记录文本 */
  digest: string;
}

/** 响应体 */
export interface StepSummaryResponse {
  /** 是否成功 */
  ok: boolean;
  /** 清洗后的一行摘要 */
  caption?: string;
  /** 失败原因 */
  error?: string;
}

/** 请求工具步一行摘要（manual：由调用方按步触发，不阻塞主流） */
export const useStepSummaryRequest = () =>
  useRequest<StepSummaryResponse, StepSummaryBody>(
    {
      url: NodeIPCServerUrl.IdeStepSummaryRpc,
      method: 'post',
    },
    { manual: true },
  );
