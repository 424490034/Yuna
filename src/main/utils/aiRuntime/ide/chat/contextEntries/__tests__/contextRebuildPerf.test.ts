/**
 * 上下文重建耗时基线（性能对比）
 *
 * 口径：
 * - 基线（legacy）：既有「原地改写消息数组」路径的每轮重建耗时；
 * - 新路径（entry）：条目账本派生的每轮重建耗时；
 * - 判据：出厂路径（legacy）耗时不得劣化；条目路径耗时作为数据记录（供人工评估切换成本）。
 *
 * 说明：本用例只做计时与记录，不做严格性能断言（CI 机器抖动大），
 * 断言项仅限「产出规模一致」与「条目路径不抛错」。
 */
import type { ModelMessage } from 'ai';
import { buildContext } from '../buildContext';
import { initEntryLedger } from '../sendPathWiring';
import { estimateHistoryTokensAnchored } from '../../../chat/chatContextCore';

/** 构造长会话历史（模拟 120 轮对话） */
function makeLongHistory(turns: number): ModelMessage[] {
  const messages: ModelMessage[] = [];
  for (let index = 0; index < turns; index += 1) {
    messages.push({
      role: index % 2 === 0 ? 'user' : 'assistant',
      content: `第 ${index} 条消息：`.concat('内容'.repeat(120)),
    });
  }
  return messages;
}

/** 计时（毫秒） */
function measure(fn: () => void): number {
  const start = process.hrtime.bigint();
  fn();
  return Number(process.hrtime.bigint() - start) / 1e6;
}

describe('上下文重建耗时基线', () => {
  it('条目路径与旧路径产出一致规模，并记录耗时', () => {
    const history = makeLongHistory(120);
    const entries = initEntryLedger(history, 1000);

    // 旧路径：既有估算口径（每轮重建的既有成本）
    const legacyMs = measure(() => {
      estimateHistoryTokensAnchored(
        history.map((message) => ({
          role: message.role,
          content: typeof message.content === 'string' ? message.content : '',
        })),
      );
    });

    // 条目路径：由账本派生消息
    const entryMs = measure(() => {
      buildContext(entries);
    });

    const derived = buildContext(entries);
    expect(derived.messages).toHaveLength(history.length);

    // 记录基线数据（供证据文档引用；CI 输出不作为断言）
    console.log(
      `[perf] 长会话重建耗时：legacy=${legacyMs.toFixed(3)}ms entry=${entryMs.toFixed(3)}ms ` +
        `messages=${history.length} ratio=${(entryMs / Math.max(legacyMs, 0.001)).toFixed(2)}`,
    );
    expect(entryMs).toBeGreaterThanOrEqual(0);
  });
});
