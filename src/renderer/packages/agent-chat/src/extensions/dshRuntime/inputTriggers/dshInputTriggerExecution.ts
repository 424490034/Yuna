/** DSH trigger 结果到 IDE Composer 的真实编辑执行口。 */
import type { CommandClaim, PickOutcome, ReferenceInsert, TokenSpan } from './dshInputTriggerTypes';

/** IDE Composer 为触发管线提供的最小同步编辑能力。 */
export interface DshInputTriggerExecutor {
  /** 以命令 chip 替换触发区间并进入 claimed 阶段。 */
  beginCommand(claim: CommandClaim, span: TokenSpan): DshTriggerEditResult;
  /** 以通用插件引用 chip 替换触发区间。 */
  insertReference(reference: ReferenceInsert, span: TokenSpan): DshTriggerEditResult;
  /** 以普通文本替换触发区间，continue 决定是否保留菜单继续输入。 */
  insertText(text: string, span: TokenSpan, continueEditing: boolean): DshTriggerEditResult;
}

/** 一次同步编辑的明确结果，保留拒绝原因并让异常可被上层记录。 */
export type DshTriggerEditResult =
  | { readonly kind: 'applied' }
  | { readonly kind: 'rejected'; readonly reason: string }
  | { readonly kind: 'failed'; readonly error: unknown };
/** pick outcome 的执行结果；ignored 表示 handled 或 undefined，由调用方决定是否消费按键。 */
export type DshTriggerOutcomeResult = DshTriggerEditResult | { readonly kind: 'ignored' };

/** 执行 source 返回的 pick outcome；handled 由调用方消费，不在这里伪造编辑。 */
export function executeDshTriggerOutcome(
  executor: DshInputTriggerExecutor | undefined,
  outcome: PickOutcome,
  span: TokenSpan,
): DshTriggerOutcomeResult {
  if (outcome === undefined || outcome === 'handled') return { kind: 'ignored' };
  if (executor === undefined) return { kind: 'rejected', reason: '当前 Composer 尚未挂载编辑执行器' };
  try {
    if ('claim' in outcome) return executor.beginCommand(outcome.claim, span);
    if ('text' in outcome) return executor.insertText(outcome.text, span, outcome.continue === true);
    return executor.insertReference(outcome.insert, span);
  } catch (error) {
    return { kind: 'failed', error };
  }
}

/** 只有已应用结果才应阻止浏览器默认行为或保留下钻状态。 */
export function isDshTriggerEditApplied(result: DshTriggerOutcomeResult): boolean {
  return result.kind === 'applied';
}
