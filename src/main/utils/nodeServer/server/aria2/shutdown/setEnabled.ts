import type { LogicFuncProps } from '../../../router';
import type { CompletionShutdownState } from '../../../../aria2/completionShutdown/types';
import { setCompletionShutdownEnabled } from '../../../../aria2/completionShutdown/runtime';

/** 启用或关闭请求 */
export interface SetCompletionShutdownEnabledRequest {
  /** 是否启用 */
  enabled: boolean;
}

type SetEnabledProps = LogicFuncProps<
  SetCompletionShutdownEnabledRequest,
  CompletionShutdownState
>;

/**
 * 启用或关闭完成后关机
 * @param props 请求上下文
 * @returns 状态快照
 */
export default async function setCompletionShutdownEnabledHandler(
  props: SetEnabledProps,
): Promise<CompletionShutdownState> {
  const enabled = props.requestBody.body?.enabled;
  if (typeof enabled !== 'boolean') {
    throw new Error('enabled 必须为布尔值');
  }
  return setCompletionShutdownEnabled(enabled);
}
