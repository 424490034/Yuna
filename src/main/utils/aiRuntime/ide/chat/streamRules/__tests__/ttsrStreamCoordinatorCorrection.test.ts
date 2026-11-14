/**
 * 流中规则协调器单测（纠偏）
 *
 * 覆盖：异常规则降级、替换纠偏、迟到命中、白名单与作用域、
 * 缓冲上限降级、中断与纠正提示。
 */
import {
  TTSR_STREAM_MAX_CORRECTIONS,
  buildTtsrCorrectionInstruction,
  type TtsrStreamTelemetryEvent,
} from '../ttsrStreamCoordinator';
import { feed, makeCoordinator } from './helpers/ttsrFeed';

describe('流规则 · 异常规则降级', () => {
  it('非法正则被记录并跳过，其余规则继续生效', () => {
    const coordinator = makeCoordinator({
      rules: [
        { name: 'bad-pattern', pattern: '(' },
        { name: 'bad-flag', pattern: 'X', flags: 'zz' },
        { name: 'good', pattern: 'DANGER', correction: '修正' },
      ],
    });
    expect(coordinator.getCompileIssues()).toHaveLength(2);
    expect(coordinator.getCompileIssues().map((issue) => issue.ruleName)).toEqual([
      'bad-pattern',
      'bad-flag',
    ]);
    const result = feed(coordinator, [{ delta: 'DANGER', final: true }]);
    expect(result.matches).toHaveLength(1);
    expect(result.matches[0].ruleName).toBe('good');
    expect(coordinator.getStats().degraded).toBe(2);
  });
});

describe('流规则 · 替换纠偏', () => {
  it('跨块命中后输出替换文本', () => {
    const coordinator = makeCoordinator({
      rules: [
        {
          name: 'replace-danger',
          pattern: 'DANGER',
          action: 'replace',
          replacement: 'SAFE',
        },
      ],
    });
    const result = feed(coordinator, [
      { delta: 'xxDA' },
      { delta: 'NGERyy', final: true },
    ]);
    expect(result.text).toBe('xxSAFEyy');
    expect(result.matches).toHaveLength(1);
    expect(result.matches[0].action).toBe('replace');
    expect(result.matches[0].applied).toBe(true);
    expect(coordinator.getStats().replacements).toBe(1);
  });

  it('命中已输出区域时降级为提示并记录迟到命中', () => {
    const events: TtsrStreamTelemetryEvent[] = [];
    const coordinator = makeCoordinator(
      {
        holdbackChars: 0,
        rules: [
          {
            name: 'late-replace',
            // info 通配跨度超过模式长度估算，完成时起点已落在下发区域
            pattern: 'A.*B',
            action: 'replace',
            replacement: 'SAFE',
          },
        ],
      },
      (event) => events.push(event),
    );
    const result = feed(coordinator, [
      { delta: `A${'x'.repeat(100)}` },
      { delta: 'B', final: true },
    ]);
    expect(result.matches).toHaveLength(1);
    expect(result.matches[0].applied).toBe(false);
    expect(result.matches[0].action).toBe('warn');
    expect(events.some((event) => event.kind === 'late_match')).toBe(true);
    expect(coordinator.getStats().lateMatches).toBe(1);
  });
});

describe('流规则 · 白名单与作用域', () => {
  it('白名单之外的规则不参与匹配', () => {
    const coordinator = makeCoordinator({
      allowRules: ['allowed'],
      rules: [
        { name: 'allowed', pattern: 'AAA', correction: 'A' },
        { name: 'blocked', pattern: 'BBB', correction: 'B' },
      ],
    });
    const result = feed(coordinator, [{ delta: 'AAABBB', final: true }]);
    expect(result.matches.map((match) => match.ruleName)).toEqual(['allowed']);
  });

  it('空白名单关闭全部规则', () => {
    const coordinator = makeCoordinator({
      allowRules: [],
      rules: [{ name: 'any', pattern: 'AAA' }],
    });
    const result = feed(coordinator, [{ delta: 'AAA', final: true }]);
    expect(result.matches).toEqual([]);
  });

  it('仅正文来源参与匹配', () => {
    const coordinator = makeCoordinator({
      rules: [{ name: 'text-only', pattern: 'DANGER' }],
    });
    const result = feed(coordinator, [{ key: 'text', delta: 'DANGER', final: true }]);
    expect(result.matches).toHaveLength(1);
  });
});

describe('流规则 · 缓冲上限降级', () => {
  it('超过上限后停止匹配并原样输出', () => {
    const events: TtsrStreamTelemetryEvent[] = [];
    const coordinator = makeCoordinator(
      { maxBufferChars: 8 },
      (event) => events.push(event),
    );
    const result = feed(coordinator, [
      { delta: 'abcdefghij' },
      { delta: 'Z', final: true },
    ]);
    expect(result.text).toBe('abcdefghijZ');
    expect(result.matches).toEqual([]);
    expect(events.some((event) => event.kind === 'buffer_overflow')).toBe(true);
    expect(coordinator.getStats().degraded).toBe(1);
  });
});

describe('流规则 · 中断与纠正提示', () => {
  it('中断动作返回可注入的纠正指令', () => {
    const coordinator = makeCoordinator({
      rules: [
        {
          name: 'interrupt-danger',
          pattern: 'DANGER',
          action: 'interrupt',
          correction: '请停止并改用安全表述',
        },
      ],
    });
    const first = coordinator.push({
      streamKey: 's',
      source: 'text',
      delta: 'DANGER',
    });
    expect(first.interrupt).toBe(true);
    expect(first.interruptCorrection).toContain('请停止并改用安全表述');
    const instruction = buildTtsrCorrectionInstruction({
      notices: first.notices,
      attempt: 1,
      maxAttempts: TTSR_STREAM_MAX_CORRECTIONS,
    });
    expect(instruction).toContain('请停止并改用安全表述');
    expect(instruction).toContain(`1/${TTSR_STREAM_MAX_CORRECTIONS}`);
  });

  it('中断指令按投喂时尝试次数生成（宿主直接消费）', () => {
    const coordinator = makeCoordinator({
      rules: [
        {
          name: 'stop',
          pattern: 'STOP',
          action: 'interrupt',
          correction: '请立即停止',
        },
      ],
    });
    const decision = coordinator.push({
      streamKey: 's',
      source: 'text',
      delta: 'STOP',
      correctionAttempt: 2,
      correctionMaxAttempts: 3,
    });
    expect(decision.interrupt).toBe(true);
    expect(decision.interruptCorrection).toContain('2/3');
  });
});
