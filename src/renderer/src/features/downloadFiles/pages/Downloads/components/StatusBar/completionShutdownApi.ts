import { useRequest } from '../../../../../../hooks/useRequest';
import type { CompletionShutdownState } from './types';

/** 完成后关机接口路径 */
export const COMPLETION_SHUTDOWN_API = {
  getState: '/aria2/shutdown/get-state',
  setEnabled: '/aria2/shutdown/set-enabled',
  cancel: '/aria2/shutdown/cancel',
} as const;

/** 启用或关闭请求体 */
export interface CompletionShutdownEnabledRequest {
  /** 是否启用 */
  enabled: boolean;
}

/** 查询完成后关机状态 */
export const useCompletionShutdownStateRequest = () =>
  useRequest<CompletionShutdownState, null>(
    {
      url: COMPLETION_SHUTDOWN_API.getState,
      method: 'post',
    },
    { manual: true },
  );

/** 启用或关闭完成后关机 */
export const useSetCompletionShutdownEnabled = () =>
  useRequest<CompletionShutdownState, CompletionShutdownEnabledRequest>(
    {
      url: COMPLETION_SHUTDOWN_API.setEnabled,
      method: 'post',
      data: { enabled: true },
    },
    { manual: true },
  );

/** 取消完成后关机 */
export const useCancelCompletionShutdown = () =>
  useRequest<CompletionShutdownState, null>(
    {
      url: COMPLETION_SHUTDOWN_API.cancel,
      method: 'post',
    },
    { manual: true },
  );
