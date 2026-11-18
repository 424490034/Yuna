/**
 * @jest-environment node
 */
// info compactionSettings 单测：类型面 + 缺省值 + 阈值解析/匹配/应用纯函数（#12 校准行）
import {
  COMPACTION_RECOVERY_BAND,
  DEFAULT_COMPACTION_SETTINGS,
  DEFAULT_RESERVE_TOKENS,
  MAX_SUMMARY_TOKENS,
  applyCompactionThresholdPair,
  applyModelCompactionThreshold,
  matchModelCompactionThreshold,
  parseCompactionPointInput,
  parseModelCompactionEntry,
  parseThresholdEntry,
  formatCompactionPointInput,
  validateAgentCompactionThresholdOverrides,
  validateModelCompactionThresholds,
  type CompactionSettings,
  type CompactionThresholdPair,
} from '../compactionSettings';

describe('compactionSettings 缺省值', () => {
  it('缺省组与蓝本常量一致（阈值 -1 关闭 / reserve 16384 / 恢复带 0.8 / 摘要上限=reserve）', () => {
    expect(DEFAULT_RESERVE_TOKENS).toBe(16384);
    expect(COMPACTION_RECOVERY_BAND).toBe(0.8);
    expect(MAX_SUMMARY_TOKENS).toBe(DEFAULT_RESERVE_TOKENS);
    expect(DEFAULT_COMPACTION_SETTINGS.enabled).toBe(true);
    expect(DEFAULT_COMPACTION_SETTINGS.strategy).toBe('context-full');
    expect(DEFAULT_COMPACTION_SETTINGS.thresholdPercent).toBe(-1);
    expect(DEFAULT_COMPACTION_SETTINGS.thresholdTokens).toBe(-1);
    expect(DEFAULT_COMPACTION_SETTINGS.keepRecentTokens).toBe(20000);
    expect(DEFAULT_COMPACTION_SETTINGS.autoContinue).toBe(true);
  });

  it('CompactionSettings 类型面字段齐全（编译期形状锚定）', () => {
    const settings: CompactionSettings = {
      ...DEFAULT_COMPACTION_SETTINGS,
      baseWindowTokens: 100000,
      midTurnEnabled: false,
      reserveTokens: 8192,
    };
    expect(settings.baseWindowTokens).toBe(100000);
    expect(settings.midTurnEnabled).toBe(false);
  });
});

describe('parseThresholdEntry / parseModelCompactionEntry', () => {
  it('正整数 token 数：thresholdPercent=-1 + thresholdTokens 生效', () => {
    expect(parseThresholdEntry(90000, false)).toEqual({ thresholdPercent: -1, thresholdTokens: 90000 });
  });

  it('百分比字符串："80%" → percent 生效 tokens=-1；越界拒绝', () => {
    expect(parseThresholdEntry('80%', false)).toEqual({ thresholdPercent: 80, thresholdTokens: -1 });
    expect(parseThresholdEntry('0%', false)).toBeUndefined();
    expect(parseThresholdEntry('101%', false)).toBeUndefined();
  });

  it('固定触发 f 前缀仅 allowFixed 模式解析', () => {
    expect(parseThresholdEntry('f90000', true)).toEqual({
      thresholdPercent: -1,
      thresholdTokens: 90000,
      fixed: true,
    });
    expect(parseThresholdEntry('f90000', false)).toBeUndefined();
    expect(parseThresholdEntry('F400K'.toLowerCase(), true)).toBeUndefined();
  });

  it('非法输入（负数/0/数组/乱串）返回 undefined', () => {
    expect(parseThresholdEntry(-1, false)).toBeUndefined();
    expect(parseThresholdEntry(0, false)).toBeUndefined();
    expect(parseThresholdEntry('abc', false)).toBeUndefined();
    expect(parseThresholdEntry(['x'], false)).toBeUndefined();
  });

  it('parseModelCompactionEntry 允许 f 前缀；裸数字串不合法（仅数字类型）', () => {
    expect(parseModelCompactionEntry('f400000')).toEqual({
      thresholdPercent: -1,
      thresholdTokens: 400000,
      fixed: true,
    });
    expect(parseModelCompactionEntry(400000)).toEqual({ thresholdPercent: -1, thresholdTokens: 400000 });
    expect(parseModelCompactionEntry('80%')).toEqual({ thresholdPercent: 80, thresholdTokens: -1 });
    expect(parseModelCompactionEntry('400000')).toBeUndefined();
  });
});

describe('validate 系列', () => {
  it('agent 阈值映射逐条归一；null 条目清继承（跳过）', () => {
    const out = validateAgentCompactionThresholdOverrides({
      main: 90000,
      reviewer: '80%',
      cleared: null,
    });
    expect(out.main).toEqual({ thresholdPercent: -1, thresholdTokens: 90000 });
    expect(out.reviewer).toEqual({ thresholdPercent: 80, thresholdTokens: -1 });
    expect(out.cleared).toBeUndefined();
  });

  it('model 阈值映射 key 校验：* 仅允许尾字符；无 / 拒绝', () => {
    expect(() => validateModelCompactionThresholds({ 'deepseek/*': 400000 })).not.toThrow();
    expect(() => validateModelCompactionThresholds({ 'a*b/c': 1 })).toThrow();
    expect(() => validateModelCompactionThresholds({ 'nomodelid': 1 })).toThrow();
    expect(() => validateModelCompactionThresholds({ 'openrouter/anthropic/*': '80%' })).not.toThrow();
  });
});

describe('matchModelCompactionThreshold', () => {
  const thresholds = {
    'deepseek/deepseek-v4': 400000,
    'deepseek/*': '80%',
    'openrouter/anthropic/*': 'f150000',
  };

  it('精确 key 优先；否则最长 * 前缀匹配', () => {
    const exact = matchModelCompactionThreshold(thresholds, { provider: 'deepseek', id: 'deepseek-v4' });
    expect(exact?.key).toBe('deepseek/deepseek-v4');
    expect(exact?.threshold.thresholdTokens).toBe(400000);

    const prefix = matchModelCompactionThreshold(thresholds, { provider: 'deepseek', id: 'deepseek-chat' });
    expect(prefix?.key).toBe('deepseek/*');

    const nested = matchModelCompactionThreshold(thresholds, { provider: 'openrouter', id: 'anthropic/claude' });
    expect(nested?.threshold.fixed).toBe(true);
  });

  it('无匹配返回 undefined', () => {
    expect(matchModelCompactionThreshold(thresholds, { provider: 'openai', id: 'gpt' })).toBeUndefined();
  });
});

describe('applyCompactionThresholdPair / applyModelCompactionThreshold', () => {
  it('非 fixed 的 token 条目作为 baseWindow（窗口替身），清全局固定阈值', () => {
    const applied = applyCompactionThresholdPair({ ...DEFAULT_COMPACTION_SETTINGS }, {
      thresholdPercent: -1,
      thresholdTokens: 90000,
    });
    expect(applied.thresholdTokens).toBe(-1);
    expect(applied.baseWindowTokens).toBe(90000);
  });

  it('fixed 条目为精确触发；percent 条目替换双字段', () => {
    const fixed = applyCompactionThresholdPair({ ...DEFAULT_COMPACTION_SETTINGS }, {
      thresholdPercent: -1,
      thresholdTokens: 90000,
      fixed: true,
    });
    expect(fixed.thresholdTokens).toBe(90000);
    expect(fixed.baseWindowTokens).toBeUndefined();

    const percent = applyCompactionThresholdPair({ ...DEFAULT_COMPACTION_SETTINGS }, {
      thresholdPercent: 80,
      thresholdTokens: -1,
    });
    expect(percent.thresholdPercent).toBe(80);
    expect(percent.thresholdTokens).toBe(-1);
  });

  it('applyModelCompactionThreshold 按模型应用条目；无模型/无匹配原样返回', () => {
    const thresholds = { 'deepseek/*': 90000 };
    const applied = applyModelCompactionThreshold({ ...DEFAULT_COMPACTION_SETTINGS }, thresholds, {
      provider: 'deepseek',
      id: 'deepseek-chat',
    });
    expect(applied.baseWindowTokens).toBe(90000);
    const untouched = applyModelCompactionThreshold({ ...DEFAULT_COMPACTION_SETTINGS }, thresholds, {
      provider: 'openai',
      id: 'gpt',
    });
    expect(untouched.baseWindowTokens).toBeUndefined();
    expect(untouched).toEqual(DEFAULT_COMPACTION_SETTINGS);
  });
});

describe('parseCompactionPointInput / formatCompactionPointInput 往返', () => {
  it('token 数/kmb 后缀/f 前缀/百分比/空串五形态', () => {
    expect(parseCompactionPointInput('90000')).toBe(90000);
    expect(parseCompactionPointInput('90k')).toBe(90000);
    expect(parseCompactionPointInput('1m')).toBe(1_000_000);
    expect(parseCompactionPointInput('f400k')).toBe('f400000');
    expect(parseCompactionPointInput('80%')).toBe('80%');
    expect(parseCompactionPointInput('')).toBeNull();
    expect(() => parseCompactionPointInput('abc')).toThrow();
    expect(() => parseCompactionPointInput('0%')).toThrow();
  });

  it('format 读回与 parse 互逆', () => {
    const pair: CompactionThresholdPair = { thresholdPercent: -1, thresholdTokens: 90000 };
    expect(formatCompactionPointInput(pair)).toBe('90k');
    expect(formatCompactionPointInput({ thresholdPercent: -1, thresholdTokens: 400000, fixed: true })).toBe('f400k');
    expect(formatCompactionPointInput({ thresholdPercent: 80, thresholdTokens: -1 })).toBe('80%');
  });
});
