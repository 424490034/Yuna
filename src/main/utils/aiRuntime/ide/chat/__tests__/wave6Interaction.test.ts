/**
 * Wave 6 交互能力单测
 *
 * 覆盖：steer 队列接受/延迟/顺序、流式 steering 中止保全、
 * 上下文报告来源归因。
 */
import { createSteerQueue } from '../streamingSteer/steerQueue';
import { markIncompleteOutput, resolveStreamingSteer } from '../streamingSteer/streamingSteerCore';
import {
  aggregateByKind,
  buildContextReport,
  type ContextSourceUsage,
} from '../contextReportCore';

describe('steer 队列（T6.1）', () => {
  it('按入队顺序接受', () => {
    const queue = createSteerQueue();
    queue.enqueue('第一条');
    queue.enqueue('第二条');
    expect(queue.accept().entry?.text).toBe('第一条');
    expect(queue.accept().entry?.text).toBe('第二条');
  });

  it('延迟后同轮不得注入（统一延迟到下一轮）', () => {
    const queue = createSteerQueue();
    queue.enqueue('甲');
    queue.delayCurrentTurn();
    expect(queue.accept().disposition).toBe('delayed');
    queue.enqueue('乙');
    expect(queue.accept().disposition).toBe('delayed');
    expect(queue.pending().map((item) => item.text)).toEqual(['甲', '乙']);
  });

  it('新一轮开始后按序继续投递', () => {
    const queue = createSteerQueue();
    queue.enqueue('甲');
    queue.enqueue('乙');
    queue.delayCurrentTurn();
    queue.beginTurn();
    expect(queue.accept().entry?.text).toBe('甲');
    expect(queue.accept().entry?.text).toBe('乙');
    expect(queue.accept().disposition).toBe('empty');
  });

  it('容量上限保护（保留最新条目）', () => {
    const queue = createSteerQueue({ maxPending: 2 });
    queue.enqueue('1');
    queue.enqueue('2');
    queue.enqueue('3');
    expect(queue.pending().map((item) => item.text)).toEqual(['2', '3']);
  });

  it('已消费条目可观测', () => {
    const queue = createSteerQueue();
    queue.enqueue('甲');
    queue.accept();
    expect(queue.consumed().map((item) => item.text)).toEqual(['甲']);
  });
});

describe('流式 steering（T6.2）', () => {
  it('中止当次生成但保留已产出并标记不完整', () => {
    const outcome = resolveStreamingSteer({ produced: '已产出内容', aborted: true, steerText: '换个方向' });
    expect(outcome.keptText).toBe('已产出内容');
    expect(outcome.incomplete).toBe(true);
    expect(outcome.nextStepSteer).toBe('换个方向');
  });

  it('无 steer 时不改变完整性', () => {
    const outcome = resolveStreamingSteer({ produced: '内容', aborted: false, steerText: '' });
    expect(outcome.incomplete).toBe(false);
    expect(outcome.nextStepSteer).toBe('');
  });

  it('不完整产出落库时带标记且幂等', () => {
    const marked = markIncompleteOutput('内容', true);
    expect(marked).toContain('中止');
    expect(markIncompleteOutput(marked, true)).toBe(marked);
    expect(markIncompleteOutput('内容', false)).toBe('内容');
  });
});

describe('上下文报告（T6.3）', () => {
  const usages: ContextSourceUsage[] = [
    { kind: 'system', source: 'system-prompt', tokens: 300 },
    { kind: 'tools', source: 'tool-definitions', tokens: 500 },
    { kind: 'history', source: 'messages', tokens: 200 },
  ];

  it('按 token 降序并给出占比', () => {
    const report = buildContextReport(usages);
    expect(report.totalTokens).toBe(1000);
    expect(report.entries[0].source).toBe('tool-definitions');
    expect(report.entries[0].percent).toBeCloseTo(0.5);
    expect(report.message).toContain('工具定义');
  });

  it('可回答「谁吃满上下文」', () => {
    const report = buildContextReport(usages, { topN: 1 });
    expect(report.entries).toHaveLength(1);
    expect(report.topSource?.tokens).toBe(500);
  });

  it('空上下文不报错', () => {
    const report = buildContextReport([]);
    expect(report.totalTokens).toBe(0);
    expect(report.entries).toEqual([]);
    expect(report.message).toContain('为空');
  });

  it('按类型聚合', () => {
    const aggregated = aggregateByKind(usages);
    expect(aggregated.tools).toBe(500);
    expect(aggregated.history).toBe(200);
    expect(aggregated.memory).toBe(0);
  });
});
