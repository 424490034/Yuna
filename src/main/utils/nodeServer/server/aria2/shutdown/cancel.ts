import type { LogicFuncProps } from '../../../router';
import type { CompletionShutdownState } from '../../../../aria2/completionShutdown/types';
import { cancelCompletionShutdown } from '../../../../aria2/completionShutdown/runtime';

type CancelProps = LogicFuncProps<
  Record<string, never>,
  CompletionShutdownState
>;

/**
 * 取消完成后关机倒计时
 */
export default async function cancelCompletionShutdownHandler(
  _props: CancelProps,
): Promise<CompletionShutdownState> {
  return cancelCompletionShutdown();
}
