/**
 * ttsrToolDeltaPacer — 流式工具调用 TTSR 局部校验节流纯核心。
 *
 * 背景：每个流式增量都会让规则引擎在累积缓冲上重新扫描整段工具参数（编辑类还要解析
 * 出涉及文件），逐增量校验是 O(n²)，大编辑会把事件循环占住很久。
 * 策略：同一工具调用的首个增量立即校验；之后仅在「出现换行」且「距上次校验 ≥ 250ms」
 * 时校验，跳过的文本累积到下一次校验；工具参数结束（final）仍校验最终全文。
 */

/** 两次局部校验的最小间隔（毫秒） */
export const TTSR_TOOL_CHECK_INTERVAL_MS = 250;

/** 单个流式工具调用的局部校验节流状态 */
interface ToolDeltaPace {
  /** 上次校验时刻（毫秒） */
  checkedAt: number;
  /** 自上次校验后累积、仍待投喂的增量文本 */
  pending: string;
  /** 累积文本是否已出现换行（裸换行或 JSON 转义换行） */
  lineDone: boolean;
}

/** 流式工具调用 TTSR 局部校验节流器（按工具调用 id 隔离状态） */
export class TtsrToolDeltaPacer {
  /** 各工具调用的节流状态 */
  private readonly paces = new Map<string, ToolDeltaPace>();

  /** 校验最小间隔（毫秒） */
  private readonly intervalMs: number;

  /**
   * @param intervalMs 两次局部校验的最小间隔（毫秒；默认 250）
   */
  constructor(intervalMs: number = TTSR_TOOL_CHECK_INTERVAL_MS) {
    this.intervalMs = intervalMs;
  }

  /**
   * 投喂一个工具参数增量，返回本次应投喂校验的文本（跳过时返回 undefined）。
   * 首个增量立即返回；之后等待换行且间隔达阈值，跳过文本累积进下一次返回。
   * @param key 工具调用 id
   * @param delta 增量文本
   * @param now 当前时刻（毫秒，默认 Date.now）
   * @returns 应校验文本；跳过时为 undefined
   */
  pace(key: string, delta: string, now: number = Date.now()): string | undefined {
    const pace = this.paces.get(key);
    if (!pace) {
      // info 首个增量立即校验，建立节流状态
      this.paces.set(key, { checkedAt: now, pending: '', lineDone: false });
      return delta;
    }
    pace.pending += delta;
    // info 裸换行或 JSON 转义换行（跨增量拆分时延后到下一行）都算完成一行
    pace.lineDone ||= delta.includes('\n') || delta.includes('\\n');
    if (!pace.lineDone || now - pace.checkedAt < this.intervalMs) {
      return undefined;
    }
    const text = pace.pending;
    pace.checkedAt = now;
    pace.pending = '';
    pace.lineDone = false;
    return text;
  }

  /**
   * 取出并清除某工具调用尚未校验的滞留文本（工具参数结束时调用）。
   * @param key 工具调用 id
   * @returns 滞留文本；无滞留或未登记时为 undefined
   */
  drain(key: string): string | undefined {
    const pace = this.paces.get(key);
    if (!pace) {
      return undefined;
    }
    this.paces.delete(key);
    return pace.pending.length > 0 ? pace.pending : undefined;
  }

  /** 清空全部节流状态（会话/响应重置时调用） */
  clear(): void {
    this.paces.clear();
  }
}
