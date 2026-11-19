/**
 * judgmentCooldown — 判官候选拒绝冷却（持久性拒绝后短时跳过）
 *
 * 持久性拒绝（401/402/403/404）短时重试无法恢复，按候选维度记录冷却截止时刻，
 * 冷却窗口内的判定直接短路回退，避免重复付费空转。
 */

/** 候选拒绝冷却默认时长（5 分钟，避免冷却窗口内重复付费空转） */
export const JUDGMENT_COOLDOWN_MS = 5 * 60 * 1000;

/** 冷却守卫契约（结构化最小接口，测试可注入替身） */
export interface JudgmentCooldownGuard {
  /** 候选是否仍在冷却 */
  isCoolingDown(candidateId: string, now?: number): boolean;
  /** 标记候选被拒绝；非持久性拒绝状态码忽略（返回是否已进入冷却） */
  markRejected(candidateId: string, status: number, now?: number): boolean;
  /** 标记候选因上游持续不可用（如网关耗尽凭证）进入同等冷却；缺省实现可不支持 */
  markUnavailable?(candidateId: string, now?: number): boolean;
}

/**
 * 是否为持久性拒绝状态码：短时重试无法恢复，需冷却后再试。
 * 401 凭据失效 / 402 计费上限 / 403 无权限 / 404 模型或路由不存在。
 */
export function isJudgmentRejectionStatus(status: number): boolean {
  return status === 401 || status === 402 || status === 403 || status === 404;
}

/** 候选拒绝冷却表（候选标识 → 冷却截止时间；仅持久性拒绝计入） */
export class JudgmentCooldown implements JudgmentCooldownGuard {
  /** 候选标识 → 冷却截止时刻 */
  private readonly until = new Map<string, number>();
  /** 冷却时长 */
  private readonly cooldownMs: number;

  constructor(cooldownMs: number = JUDGMENT_COOLDOWN_MS) {
    this.cooldownMs = cooldownMs;
  }

  /**
   * 标记候选被拒绝；非持久性拒绝状态码忽略。
   *
   * @param candidateId 候选标识
   * @param status HTTP 状态码
   * @param now 当前时刻（缺省系统时间）
   * @returns 是否已进入冷却
   */
  markRejected(candidateId: string, status: number, now: number = Date.now()): boolean {
    if (!isJudgmentRejectionStatus(status)) {
      return false;
    }
    this.until.set(candidateId, now + this.cooldownMs);
    return true;
  }

  /**
   * 标记候选上游持续不可用（如网关耗尽凭证）：与持久性拒绝同等冷却，
   * 网关凭证变更前重复请求必然失败。
   *
   * @param candidateId 候选标识
   * @param now 当前时刻（缺省系统时间）
   * @returns 是否写入冷却
   */
  markUnavailable(candidateId: string, now: number = Date.now()): boolean {
    this.until.set(candidateId, now + this.cooldownMs);
    return true;
  }

  /**
   * 候选是否仍在冷却（期满自动清除）。
   *
   * @param candidateId 候选标识
   * @param now 当前时刻（缺省系统时间）
   * @returns 是否冷却中
   */
  isCoolingDown(candidateId: string, now: number = Date.now()): boolean {
    const deadline = this.until.get(candidateId);
    if (deadline === undefined) {
      return false;
    }
    if (deadline <= now) {
      this.until.delete(candidateId);
      return false;
    }
    return true;
  }

  /** 清空冷却记录（测试/复位用） */
  clear(): void {
    this.until.clear();
  }
}
