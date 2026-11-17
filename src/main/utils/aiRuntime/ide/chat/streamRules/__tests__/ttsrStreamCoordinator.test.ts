/**
 * 流中规则协调器单测（基础）
 *
 * 覆盖：跨块匹配、重复触发抑制、并发流隔离、关闭直通。
 */
import type { TtsrStreamTelemetryEvent } from '../ttsrStreamCoordinator';
import { feed, makeCoordinator } from './helpers/ttsrFeed';

describe('流规则 · 跨块匹配', () => {
  it('模式跨越两个增量块时命中一次', () => {
    const coordinator = makeCoordinator();
    const result = feed(coordinator, [
      { delta: 'xxDAN' },
      { delta: 'GERyy', final: true },
    ]);
    expect(result.matches).toHaveLength(1);
    expect(result.matches[0].ruleName).toBe('no-danger');
    expect(result.matches[0].excerpt).toBe('DANGER');
    expect(result.text).toBe('xxDANGERyy');
  });

  it('结束投喂时冲刷滞留的尾部文本', () => {
    const coordinator = makeCoordinator();
    const result = feed(coordinator, [
      { delta: 'hello' },
      { delta: '', final: true },
    ]);
    expect(result.text).toBe('hello');
    expect(result.matches).toEqual([]);
  });
});

describe('流规则 · 重复触发抑制', () => {
  it('once 策略在同一流内只触发一次', () => {
    const events: TtsrStreamTelemetryEvent[] = [];
    const coordinator = makeCoordinator({}, (event) => events.push(event));
    const result = feed(coordinator, [
      { delta: 'DANGER' },
      { delta: ' 和 DANGER', final: true },
    ]);
    expect(result.matches).toHaveLength(1);
    expect(events.some((event) => event.kind === 'repeat_suppressed')).toBe(true);
  });

  it('计数策略按上限触发', () => {
    const coordinator = makeCoordinator({
      rules: [{ name: 'counted', pattern: 'X', repeat: 2 }],
    });
    const result = feed(coordinator, [{ delta: 'XXX', final: true }]);
    expect(result.matches).toHaveLength(2);
  });
});

describe('流规则 · 长模式滞留窗口', () => {
  it('超过默认滞留长度的 pattern 仍可替换生效', () => {
    const longPattern = 'a'.repeat(100);
    const coordinator = makeCoordinator({
      rules: [
        { name: 'long', pattern: longPattern, action: 'replace', replacement: 'SAFE' },
      ],
    });
    const result = feed(coordinator, [
      { delta: `${'x'.repeat(30)}${longPattern.slice(0, 90)}` },
      { delta: `${longPattern.slice(90)}${'y'.repeat(5)}`, final: true },
    ]);
    expect(result.matches).toHaveLength(1);
    expect(result.matches[0].applied).toBe(true);
    expect(result.text).toBe(`${'x'.repeat(30)}SAFE${'y'.repeat(5)}`);
  });
});

describe('流规则 · 单块多次替换', () => {
  it('同一块内重复命中按 always 全部替换', () => {
    const coordinator = makeCoordinator({
      rules: [{ name: 'dash', pattern: 'X', action: 'replace', replacement: '_', repeat: 'always' }],
    });
    const result = feed(coordinator, [{ delta: 'XXXXX', final: true }]);
    expect(result.matches).toHaveLength(5);
    expect(result.text).toBe('_____');
    expect(coordinator.getStats().replacements).toBe(5);
  });

  it('替换文本不会被同一规则再次命中', () => {
    const coordinator = makeCoordinator({
      rules: [{ name: 'loop', pattern: 'X', action: 'replace', replacement: 'XX', repeat: 'always' }],
    });
    const result = feed(coordinator, [{ delta: 'X', final: true }]);
    expect(result.matches).toHaveLength(1);
    expect(result.text).toBe('XX');
  });
});

describe('流规则 · 并发流隔离', () => {
  it('不同流的缓冲与抑制状态互不影响', () => {
    const coordinator = makeCoordinator();
    const result = feed(coordinator, [
      { key: 'a', delta: 'DANGER' },
      { key: 'b', delta: 'DANGER' },
      { key: 'a', delta: 'DANGER', final: true },
      { key: 'b', delta: 'DANGER', final: true },
    ]);
    expect(result.matches).toHaveLength(2);
    expect(result.matches.map((match) => match.ruleName)).toEqual(['no-danger', 'no-danger']);
    expect(coordinator.getStats().streams).toBe(0);
  });

  it('单流重置后可以重新触发', () => {
    const coordinator = makeCoordinator();
    feed(coordinator, [{ key: 'a', delta: 'DANGER' }]);
    coordinator.resetStream('a');
    const again = feed(coordinator, [{ key: 'a', delta: 'DANGER', final: true }]);
    expect(again.matches).toHaveLength(1);
  });
});

describe('流规则 · 关闭直通', () => {
  it('全局关闭时原样输出且不登记规则', () => {
    const coordinator = makeCoordinator({ enabled: false });
    const result = feed(coordinator, [{ delta: 'DANGER', final: true }]);
    expect(result.text).toBe('DANGER');
    expect(result.matches).toEqual([]);
    expect(result.notices).toEqual([]);
    expect(coordinator.getStats().matches).toBe(0);
  });

  it('开启但无规则时直通', () => {
    const coordinator = makeCoordinator({ rules: [] });
    const result = feed(coordinator, [{ delta: 'DANGER', final: true }]);
    expect(result.text).toBe('DANGER');
    expect(result.matches).toEqual([]);
  });
});
