import type { LogicFuncProps } from '../../../router';
import type { CompletionShutdownState } from '../../../../aria2/completionShutdown/types';
import { getCompletionShutdownState } from '../../../../aria2/completionShutdown/runtime';

type GetStateProps = LogicFuncProps<
  Record<string, never>,
  CompletionShutdownState
>;

/**
 * 查询完成后关机状态
 */
export default async function getCompletionShutdownStateHandler(
  _props: GetStateProps,
): Promise<CompletionShutdownState> {
  return getCompletionShutdownState();
}
