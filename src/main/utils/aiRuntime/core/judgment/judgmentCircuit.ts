/**
 * judgmentCircuit — 判官守卫状态（连续拒绝计数 + 熔断/半开恢复）
 *
 * 按候选维度记录连续拒绝次数：达到阈值即熔断（open），冷却窗口内该候选
 * 的判定直接短路回退；窗口期满进入半开（half-open）放行探测请求，
 * 探测成功回到闭合（closed）并清零计数，探测失败重新熔断。
 */

/** 默认连续拒绝熔断阈值 */
export const JUDGMENT_CIRCUIT_THRESHOLD = 3;

/** 默认熔断持续时间（期满进入半开放行探测） */
export const JUDGMENT_CIRCUIT_OPEN_MS = 60 * 1000;

/** 守卫状态：闭合 / 熔断 / 半开 */
export type JudgmentCircuitState = 'closed' | 'open' | 'half-open';

/** 熔断器选项 */
export interface JudgmentCircuitOptions {
  /** 连续拒绝熔断阈值（缺省取 JUDGMENT_CIRCUIT_THRESHOLD） */
  threshold?: number;
  /** 熔断持续时间（缺省取 JUDGMENT_CIRCUIT_OPEN_MS） */
  openMs?: number;
  /** 时钟源（测试可注入受控时钟，缺省系统时间） */
  now?: () => number;
}

/** 候选守卫条目 */
interface JudgmentCircuitEntry {
  /** 连续拒绝计数 */
  failures: number;
  /** 最近一次熔断时刻（undefined = 未熔断） */
  openedAt: number | undefined;
}

/** 判官守卫熔断器（候选维度独立计数） */
export class JudgmentCircuit {
  /** 候选标识 → 守卫条目 */
  private readonly entries = new Map<string, JudgmentCircuitEntry>();
  /** 熔断阈值 */
  private readonly threshold: number;
  /** 熔断持续时间 */
  private readonly openMs: number;
  /** 时钟源 */
  private readonly now: () => number;

  constructor(options: JudgmentCircuitOptions = {}) {
    this.threshold = options.threshold ?? JUDGMENT_CIRCUIT_THRESHOLD;
    this.openMs = options.openMs ?? JUDGMENT_CIRCUIT_OPEN_MS;
    this.now = options.now ?? Date.now;
  }

  /**
   * 记录一次判定成功：回到闭合并清零该候选计数。
   *
   * @param candidateId 候选标识
   */
  recordSuccess(candidateId: string): void {
    this.entries.delete(candidateId);
  }

  /**
   * 记录一次拒绝：计数 +1，达阈值（或半开探测失败）即（重新）熔断。
   *
   * @param candidateId 候选标识
   */
  recordRejection(candidateId: string): void {
    const entry = this.entries.get(candidateId) ?? { failures: 0, openedAt: undefined };
    entry.failures += 1;
    if (entry.failures >= this.threshold || entry.openedAt !== undefined) {
      entry.openedAt = this.now();
    }
    this.entries.set(candidateId, entry);
  }

  /**
   * 当前守卫状态：闭合 / 熔断 / 半开（熔断期满未探测即半开）。
   *
   * @param candidateId 候选标识
   * @param at 判定时刻（缺省时钟源）
   * @returns 守卫状态
   */
  state(candidateId: string, at: number = this.now()): JudgmentCircuitState {
    const entry = this.entries.get(candidateId);
    if (entry === undefined || entry.failures < this.threshold) {
      return 'closed';
    }
    if (entry.openedAt !== undefined && at - entry.openedAt < this.openMs) {
      return 'open';
    }
    return 'half-open';
  }

  /**
   * 候选是否被熔断拦截（仅 open 拦截；半开放行探测，闭合放行）。
   *
   * @param candidateId 候选标识
   * @param at 判定时刻（缺省时钟源）
   * @returns 是否拦截
   */
  isOpen(candidateId: string, at: number = this.now()): boolean {
    return this.state(candidateId, at) === 'open';
  }

  /** 清空全部守卫状态（测试/复位用） */
  clear(): void {
    this.entries.clear();
  }
}
