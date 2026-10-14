// info completionProbeCore 单测：退避表钳制 / 百分比解析 / 提示词装配 / 启用判据
import {
  PROBE_DELAYS_MS,
  buildCompletionProbePrompt,
  nextProbeDelayMs,
  parseCompletionPercent,
  shouldEnableCompletionProbe,
} from '../completionProbeCore';

describe('nextProbeDelayMs', () => {
  it('退避表为 [2,5,10,30,60] 分钟', () => {
    expect(PROBE_DELAYS_MS).toEqual([
      2 * 60_000,
      5 * 60_000,
      10 * 60_000,
      30 * 60_000,
      60 * 60_000,
    ]);
  });

  it('按步次递增取表项', () => {
    expect(nextProbeDelayMs(0)).toBe(2 * 60_000);
    expect(nextProbeDelayMs(3)).toBe(30 * 60_000);
    expect(nextProbeDelayMs(4)).toBe(60 * 60_000);
  });

  it('超出表长钳制到最后一项（1 小时重复）', () => {
    expect(nextProbeDelayMs(5)).toBe(60 * 60_000);
    expect(nextProbeDelayMs(99)).toBe(60 * 60_000);
  });

  it('负数/非整步次钳制到首项', () => {
    expect(nextProbeDelayMs(-1)).toBe(2 * 60_000);
    expect(nextProbeDelayMs(0.9)).toBe(2 * 60_000);
  });
});

describe('parseCompletionPercent', () => {
  it('提取并四舍五入', () => {
    expect(parseCompletionPercent('40%')).toBe(40);
    expect(parseCompletionPercent('~65 %')).toBe(65);
    expect(parseCompletionPercent('Roughly 70.4%.')).toBe(70);
  });

  it('钳制到 0–100', () => {
    expect(parseCompletionPercent('150%')).toBe(100);
    expect(parseCompletionPercent('0%')).toBe(0);
  });

  it('无百分比返回 undefined', () => {
    expect(parseCompletionPercent('not sure yet')).toBeUndefined();
    expect(parseCompletionPercent('')).toBeUndefined();
  });
});

describe('buildCompletionProbePrompt', () => {
  it('无 inflight 与 previous 时不出现对应段', () => {
    const prompt = buildCompletionProbePrompt({});
    expect(prompt).toContain('Estimate how much of your assigned task is complete');
    expect(prompt).not.toContain('still being written');
    expect(prompt).not.toContain('previous estimate');
    expect(prompt).toContain('NEVER use tools.');
  });

  it('带 inflight 时列出工具与字符数', () => {
    const prompt = buildCompletionProbePrompt({
      inflight: [{ name: 'write', path: 'src/a.ts', chars: 1234 }],
    });
    expect(prompt).toContain('`write` (src/a.ts): 1234 characters');
    expect(prompt).toContain('Count that work as done so far.');
  });

  it('带 previous 时给出更新指引', () => {
    const prompt = buildCompletionProbePrompt({
      previous: { percent: 42, agoText: '5 minutes' },
    });
    expect(prompt).toContain('previous estimate, 5 minutes ago, was 42%');
  });
});

describe('shouldEnableCompletionProbe', () => {
  it('直属子代理 + 开关开启 → 启用', () => {
    expect(
      shouldEnableCompletionProbe({ settingEnabled: true, parentDepth: 0 }),
    ).toBe(true);
  });

  it('开关关闭或嵌套深度 > 0 → 禁用', () => {
    expect(
      shouldEnableCompletionProbe({ settingEnabled: false, parentDepth: 0 }),
    ).toBe(false);
    expect(
      shouldEnableCompletionProbe({ settingEnabled: true, parentDepth: 1 }),
    ).toBe(false);
  });
});
