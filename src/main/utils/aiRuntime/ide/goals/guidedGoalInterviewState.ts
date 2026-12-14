/**
 * guidedGoalInterviewState — /guided-goal 访谈活跃态登记（进程级按线程）
 * 访谈期间目标工具需对模型可见（访谈以 goal create 收口）；目标状态落定即清除。
 */

/** 访谈活跃线程集合 */
const interviewThreads = new Set<string>();

/**
 * 标记线程进入访谈态（/guided-goal 派发前调用）
 * @param threadId 线程 id
 */
export function startGuidedGoalInterview(threadId: string): void {
  interviewThreads.add(threadId);
}

/**
 * 清除线程访谈态（目标落定、线程销毁或访谈中止时调用）
 * @param threadId 线程 id
 */
export function endGuidedGoalInterview(threadId: string): void {
  interviewThreads.delete(threadId);
}

/**
 * 线程是否处于访谈态（目标工具条件注册与前置校验消费）
 * @param threadId 线程 id
 */
export function isGuidedGoalInterviewActive(threadId: string): boolean {
  return interviewThreads.has(threadId);
}
