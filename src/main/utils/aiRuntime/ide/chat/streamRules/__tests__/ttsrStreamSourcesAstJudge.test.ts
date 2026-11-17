/**
 * 流规则来源 / 结构匹配 / 判官测试
 *
 * 覆盖 thinking/tool 作用域、跨流每轮一次抑制、ast-grep 增量快照与判官提示。
 */
import {
  createTtsrStreamCoordinator,
  type TtsrStreamTelemetryEvent,
} from '../ttsrStreamCoordinator';
import { createTtsrAstMatcher } from '../ttsrAstMatcher';
import { feed, makeCoordinator } from './helpers/ttsrFeed';

describe('流规则 · 来源作用域', () => {
  it('thinking 规则只匹配思考流', () => {
    const coordinator = makeCoordinator({
      rules: [{ name: 'think-only', pattern: 'BAD', scope: 'thinking' }],
    });
    const textResult = feed(coordinator, [{ delta: 'BAD', final: true }]);
    expect(textResult.matches).toEqual([]);
    const thinkResult = feed(coordinator, [
      { key: 'thinking', source: 'thinking', delta: 'BAD', final: true },
    ]);
    expect(thinkResult.matches).toHaveLength(1);
  });

  it('tool 规则只匹配工具流', () => {
    const coordinator = makeCoordinator({
      rules: [{ name: 'tool-only', pattern: 'EDIT', scope: 'tool' }],
    });
    const textResult = feed(coordinator, [{ delta: 'EDIT', final: true }]);
    expect(textResult.matches).toEqual([]);
    const toolResult = feed(coordinator, [
      { key: 'tool:1', source: 'tool', delta: 'EDIT', final: true },
    ]);
    expect(toolResult.matches).toHaveLength(1);
  });

  it('once 规则跨正文与思考流每轮最多一次', () => {
    const events: TtsrStreamTelemetryEvent[] = [];
    const coordinator = makeCoordinator(
      { rules: [{ name: 'once', pattern: 'DANGER', scope: ['text', 'thinking'] }] },
      (event) => events.push(event),
    );
    const first = feed(coordinator, [{ delta: 'DANGER', final: true }]);
    const second = feed(coordinator, [
      { key: 'thinking', source: 'thinking', delta: 'DANGER', final: true },
    ]);
    expect(first.matches).toHaveLength(1);
    expect(second.matches).toEqual([]);
    expect(events.some((event) => event.kind === 'repeat_suppressed')).toBe(true);
  });
});

describe('流规则 · 结构匹配', () => {
  it('工具快照命中 ast-grep 模式并可中断', async () => {
    const coordinator = createTtsrStreamCoordinator({
      config: {
        enabled: true,
        rules: [
          {
            name: 'no-console',
            astCondition: 'console.log($A)',
            scope: 'tool',
            action: 'interrupt',
            correction: '不要写 console',
          },
        ],
      },
      astMatcher: createTtsrAstMatcher(),
    });
    const decision = await coordinator.pushAstSnapshot({
      streamKey: 'tool:1',
      snapshot: 'console.log("x");',
      filePath: 'sample.ts',
      toolName: 'edit',
    });
    expect(decision.matches).toHaveLength(1);
    expect(decision.matches[0].ruleName).toBe('no-console');
    expect(decision.interrupt).toBe(true);
    expect(decision.interruptCorrection).toContain('不要写 console');
  });

  it('相同快照不重复执行结构匹配', async () => {
    const matcher = jest.fn().mockResolvedValue(true);
    const coordinator = createTtsrStreamCoordinator({
      config: {
        enabled: true,
        rules: [{ name: 'ast', astCondition: 'foo($A)', scope: 'tool' }],
      },
      astMatcher: matcher,
    });
    const input = { streamKey: 'tool:1', snapshot: 'foo(1);', filePath: 'a.ts' };
    const first = await coordinator.pushAstSnapshot(input);
    const second = await coordinator.pushAstSnapshot(input);
    expect(first.matches).toHaveLength(1);
    expect(second.matches).toEqual([]);
    expect(matcher).toHaveBeenCalledTimes(1);
  });
});

describe('流规则 · 判官', () => {
  it('判官判定命中后只注入不中断提示且每轮一次', async () => {
    const judge = jest.fn().mockResolvedValue(0.9);
    const coordinator = createTtsrStreamCoordinator({
      config: {
        enabled: true,
        rules: [{ name: 'judged', question: '是否包含危险操作？', correction: '避免危险操作' }],
      },
      judge,
    });
    const first = await coordinator.judgeOutput({ content: '危险操作', subject: 'reply' });
    const second = await coordinator.judgeOutput({ content: '危险操作', subject: 'reply' });
    expect(first.notices).toHaveLength(1);
    expect(first.notices[0].action).toBe('warn');
    expect(first.notices[0].correction).toBe('避免危险操作');
    expect(first.interrupt).toBe(false);
    expect(second.notices).toEqual([]);
    expect(judge).toHaveBeenCalledTimes(1);
  });

  it('判官异常时降级且不抛出', async () => {
    const events: TtsrStreamTelemetryEvent[] = [];
    const coordinator = createTtsrStreamCoordinator({
      config: {
        enabled: true,
        rules: [{ name: 'judged', question: '是否包含危险操作？' }],
      },
      judge: jest.fn().mockRejectedValue(new Error('judge down')),
      onTelemetry: (event) => events.push(event),
    });
    await expect(
      coordinator.judgeOutput({ content: '普通输出', subject: 'reply' }),
    ).resolves.toEqual({ text: '', matches: [], notices: [], interrupt: false });
    expect(events.some((event) => event.kind === 'rule_degraded')).toBe(true);
  });
});
