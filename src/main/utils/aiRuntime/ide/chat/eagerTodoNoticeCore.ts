/**
 * eagerTodoNoticeCore — 轮次起始 todo 软提醒的判定纯核心（无 IO）。
 *
 * 仅在“新线程首轮、尚无 todo、非续跑轮、委派档位非 gated”时给一次软提醒，
 * 避免每轮噪声；提醒文本为“考虑先建分阶段 todo，可跳过琐碎请求”。
 */

/** 是否给出轮次起始 todo 软提醒的判定入参 */
export interface EagerTodoInput {
  /** 会话中是否已存在 assistant 轮（首轮为 false） */
  hasAssistantTurns: boolean;
  /** 当前线程已有 todo 数量 */
  todoCount: number;
  /** 委派档位（eager/balanced/restrained/gated） */
  delegationBias: string;
  /** 是否续跑轮（续跑轮不提醒） */
  continuation: boolean;
}

/**
 * 判定是否给出轮次起始 todo 软提醒。
 * @param input 判定入参
 */
export function shouldOfferEagerTodo(input: EagerTodoInput): boolean {
  if (input.continuation) {
    return false;
  }
  if (input.hasAssistantTurns) {
    return false;
  }
  if (input.todoCount > 0) {
    return false;
  }
  return input.delegationBias === 'eager' || input.delegationBias === 'balanced';
}
