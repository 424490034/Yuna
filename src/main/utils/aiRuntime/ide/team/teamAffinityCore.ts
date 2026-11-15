/**
 * teamAffinityCore — 团队各模型链路的会话亲和角色命名空间。
 *
 * 同一线程会同时承载主轮、团队 lead、专家任务、评审与 peer 直答；
 * 共用会话 id 时必须按角色再分桶，否则同 provider/model 的线程锚点会互相覆盖。
 */

/** 团队 lead 链路角色（规划/修订/汇总/直答共用，按线程稳定） */
export function teamLeadAffinityRole(threadId: string): string {
  const id = threadId.trim();
  return id ? `team:${id}` : 'team';
}

/** 团队专家任务链路角色（每个任务独立，避免并发任务互相覆盖） */
export function teamExpertAffinityRole(taskId: string): string {
  const id = taskId.trim();
  return id ? `team-expert:${id}` : 'team-expert';
}

/** 团队评审链路角色（计划预检与交付评审按线程稳定） */
export function teamReviewAffinityRole(threadId: string): string {
  const id = threadId.trim();
  return id ? `team-review:${id}` : 'team-review';
}

/** 团队 peer/升级直答链路角色（每个发起任务独立，避免抢占专家任务链） */
export function teamPeerAffinityRole(taskId: string): string {
  const id = taskId.trim();
  return id ? `team-peer:${id}` : 'team-peer';
}
