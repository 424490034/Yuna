/**
 * geminiHeaderRunCore — Gemini 思考摘要标题 runaway 检测。
 *
 * Gemini 偶发连续输出带标题的思考摘要（"Examining Result Handling"、
 * "Refining Result Rendering" …）却不调用工具，把整个预算耗在规划上。
 * 这类标题措辞持续变化，会绕过相似度检测（正是被相似度分析剔除的对象）。
 * 连续标题数达到阈值即触发，提示模型尽快发起工具调用。
 */

/** 连续摘要标题 runaway 阈值（远高于合法硬问题深度，仍能快速命中真实病理） */
export const GEMINI_HEADER_RUNAWAY_THRESHOLD = 36;

/** 每轮允许注入的标题 runaway 提醒上限（首次提醒后继续一次，再 runaway 回落既有错误） */
export const GEMINI_HEADER_REMINDER_MAX = 1;

// info 单行是否为摘要标题：整行 ATX 标题（##...）或整行粗体/粗斜体（**Title**）
export function isReasoningSummaryHeader(line: string): boolean {
  return /^#{1,6}[ \t]+\S/.test(line) || /^\*{2,3}.+\*{2,3}$/.test(line);
}

/**
 * 统计流式思考块中连续出现的摘要标题数。
 * push 在计数首次达到阈值时返回一次 true；新思考块 / 正文 / 工具调用经 reset 重新装载。
 */
export class GeminiHeaderRunDetector {
  // info 未切分为完成行的待处理文本
  private pending = '';
  // info 当前 run 内已见标题数
  private count = 0;
  // info 首次达到阈值后闩锁，保证每个 run 至多触发一次
  private fired = false;

  /** 喂入思考增量；run 首次达到阈值返回 true */
  push(delta: string): boolean {
    if (this.fired || !delta) return false;
    this.pending += delta;
    let nl = this.pending.indexOf('\n');
    while (nl !== -1) {
      const line = this.pending.slice(0, nl).trim();
      this.pending = this.pending.slice(nl + 1);
      if (line !== '' && isReasoningSummaryHeader(line)) {
        this.count++;
        if (this.count >= GEMINI_HEADER_RUNAWAY_THRESHOLD) {
          this.fired = true;
          return true;
        }
      }
      nl = this.pending.indexOf('\n');
    }
    return false;
  }

  /** 当前 run 计数（日志 / 提醒用） */
  get headerCount(): number {
    return this.count;
  }

  /** 为新思考块重新装载：清空缓冲、计数与闩锁 */
  reset(): void {
    this.pending = '';
    this.count = 0;
    this.fired = false;
  }
}
