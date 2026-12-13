import {
  DEFAULT_EVAL_SETTINGS,
  EVAL_OUTPUT_LIMIT_BOUNDS,
  EVAL_SETTINGS_BOUNDS,
  normalizeEvalSettings,
  normalizeEvalSettingsLanguage,
} from '../evalSettingsCore';

describe('evalSettingsCore', () => {
  it('默认关闭并返回安全默认值', () => {
    // 归一化空设置
    const settings = normalizeEvalSettings();

    expect(settings).toEqual(DEFAULT_EVAL_SETTINGS);
    expect(settings.enabled).toBe(false);
    expect(settings.toolPolicy.enabled).toBe(false);
    expect(settings.language).toBe('js');
  });

  it('数值低于下限时钳制到边界', () => {
    // 低于下限的原始设置
    const settings = normalizeEvalSettings({
      perCellTimeoutMs: 1,
      maxCells: 0,
      memoryLimitBytes: 1,
      maxCodeBytes: 1,
      approvalTtlMs: 1,
      outputLimits: { maxLines: 0, maxBytes: 1, maxDepth: 0, maxArrayItems: 0, maxObjectKeys: 0 },
      toolPolicy: { maxCalls: -1 },
    });

    expect(settings.perCellTimeoutMs).toBe(EVAL_SETTINGS_BOUNDS.perCellTimeoutMs.min);
    expect(settings.maxCells).toBe(EVAL_SETTINGS_BOUNDS.maxCells.min);
    expect(settings.memoryLimitBytes).toBe(EVAL_SETTINGS_BOUNDS.memoryLimitBytes.min);
    expect(settings.maxCodeBytes).toBe(EVAL_SETTINGS_BOUNDS.maxCodeBytes.min);
    expect(settings.approvalTtlMs).toBe(EVAL_SETTINGS_BOUNDS.approvalTtlMs.min);
    expect(settings.outputLimits.maxLines).toBe(EVAL_OUTPUT_LIMIT_BOUNDS.maxLines.min);
    expect(settings.outputLimits.maxBytes).toBe(EVAL_OUTPUT_LIMIT_BOUNDS.maxBytes.min);
    expect(settings.outputLimits.maxDepth).toBe(EVAL_OUTPUT_LIMIT_BOUNDS.maxDepth.min);
    expect(settings.outputLimits.maxArrayItems).toBe(EVAL_OUTPUT_LIMIT_BOUNDS.maxArrayItems.min);
    expect(settings.outputLimits.maxObjectKeys).toBe(EVAL_OUTPUT_LIMIT_BOUNDS.maxObjectKeys.min);
    expect(settings.toolPolicy.maxCalls).toBe(EVAL_SETTINGS_BOUNDS.toolMaxCalls.min);
  });

  it('数值高于上限时钳制到边界', () => {
    // 高于上限的原始设置
    const settings = normalizeEvalSettings({
      perCellTimeoutMs: 9_999_999,
      totalBudgetMs: 9_999_999,
      maxCells: 9_999,
      maxToolCalls: 99_999,
      memoryLimitBytes: 9_999_999_999,
      maxCodeBytes: 9_999_999,
      maxPreludeBytes: 9_999_999,
      approvalTtlMs: 9_999_999,
      outputLimits: {
        maxLines: 99_999,
        maxBytes: 99 * 1024 * 1024,
        maxDepth: 99,
        maxArrayItems: 99_999,
        maxObjectKeys: 99_999,
      },
      toolPolicy: { maxCalls: 99_999 },
    });

    expect(settings.perCellTimeoutMs).toBe(EVAL_SETTINGS_BOUNDS.perCellTimeoutMs.max);
    expect(settings.totalBudgetMs).toBe(EVAL_SETTINGS_BOUNDS.totalBudgetMs.max);
    expect(settings.maxCells).toBe(EVAL_SETTINGS_BOUNDS.maxCells.max);
    expect(settings.maxToolCalls).toBe(EVAL_SETTINGS_BOUNDS.maxToolCalls.max);
    expect(settings.memoryLimitBytes).toBe(EVAL_SETTINGS_BOUNDS.memoryLimitBytes.max);
    expect(settings.maxCodeBytes).toBe(EVAL_SETTINGS_BOUNDS.maxCodeBytes.max);
    expect(settings.maxPreludeBytes).toBe(EVAL_SETTINGS_BOUNDS.maxPreludeBytes.max);
    expect(settings.approvalTtlMs).toBe(EVAL_SETTINGS_BOUNDS.approvalTtlMs.max);
    expect(settings.outputLimits.maxLines).toBe(EVAL_OUTPUT_LIMIT_BOUNDS.maxLines.max);
    expect(settings.outputLimits.maxBytes).toBe(EVAL_OUTPUT_LIMIT_BOUNDS.maxBytes.max);
    expect(settings.outputLimits.maxDepth).toBe(EVAL_OUTPUT_LIMIT_BOUNDS.maxDepth.max);
    expect(settings.outputLimits.maxArrayItems).toBe(EVAL_OUTPUT_LIMIT_BOUNDS.maxArrayItems.max);
    expect(settings.outputLimits.maxObjectKeys).toBe(EVAL_OUTPUT_LIMIT_BOUNDS.maxObjectKeys.max);
    expect(settings.toolPolicy.maxCalls).toBe(EVAL_SETTINGS_BOUNDS.toolMaxCalls.max);
  });

  it('非法类型回落到安全默认值', () => {
    // 全部字段非法的原始设置
    const settings = normalizeEvalSettings({
      enabled: 'yes',
      language: 'ruby',
      perCellTimeoutMs: 'fast',
      totalBudgetMs: Number.NaN,
      outputLimits: null,
      memoryLimitBytes: null,
      maxCells: null,
      maxToolCalls: 'many',
      maxCodeBytes: {},
      maxPreludeBytes: [],
      approvalTtlMs: false,
      allowedRoots: [1, '', 'workspace', 'workspace'],
      toolPolicy: 'off',
    });

    expect(settings.enabled).toBe(false);
    expect(settings.language).toBe('js');
    expect(settings.perCellTimeoutMs).toBe(DEFAULT_EVAL_SETTINGS.perCellTimeoutMs);
    expect(settings.totalBudgetMs).toBe(DEFAULT_EVAL_SETTINGS.totalBudgetMs);
    expect(settings.outputLimits).toEqual(DEFAULT_EVAL_SETTINGS.outputLimits);
    expect(settings.memoryLimitBytes).toBe(DEFAULT_EVAL_SETTINGS.memoryLimitBytes);
    expect(settings.maxCells).toBe(DEFAULT_EVAL_SETTINGS.maxCells);
    expect(settings.maxToolCalls).toBe(DEFAULT_EVAL_SETTINGS.maxToolCalls);
    expect(settings.maxCodeBytes).toBe(DEFAULT_EVAL_SETTINGS.maxCodeBytes);
    expect(settings.maxPreludeBytes).toBe(DEFAULT_EVAL_SETTINGS.maxPreludeBytes);
    expect(settings.approvalTtlMs).toBe(DEFAULT_EVAL_SETTINGS.approvalTtlMs);
    expect(settings.allowedRoots).toEqual(['workspace']);
    expect(settings.toolPolicy).toEqual(DEFAULT_EVAL_SETTINGS.toolPolicy);
  });

  it('空闲阈值有界且允许关闭', () => {
    // 非正数表示关闭，高于上限时钳制到边界
    const off = normalizeEvalSettings({ idleTimeoutMs: -1 });
    const zero = normalizeEvalSettings({ idleTimeoutMs: 0 });
    const high = normalizeEvalSettings({ idleTimeoutMs: 9_999_999 });

    expect(off.idleTimeoutMs).toBe(0);
    expect(zero.idleTimeoutMs).toBe(0);
    expect(high.idleTimeoutMs).toBe(EVAL_SETTINGS_BOUNDS.idleTimeoutMs.max);
  });

  it('工具策略字段独立归一化', () => {
    // 混合合法与非法的工具策略
    const settings = normalizeEvalSettings({
      toolPolicy: {
        enabled: true,
        allowedTools: ['read', 'read', '', 1],
        requireApproval: false,
        readOnly: false,
        allowNetwork: true,
        allowCommands: 'yes',
        maxCalls: 99_999,
      },
    });

    expect(settings.toolPolicy).toEqual({
      enabled: true,
      allowedTools: ['read'],
      requireApproval: false,
      readOnly: false,
      allowNetwork: true,
      allowCommands: false,
      maxCalls: EVAL_SETTINGS_BOUNDS.toolMaxCalls.max,
    });
  });

  it('环境变量透传白名单去空白去重并回落空', () => {
    // 合法与非法的混合白名单
    const settings = normalizeEvalSettings({
      envPassthrough: {
        names: [' ST_AGENT ', '', 'ST_AGENT', 1],
        prefixes: ['ATRIUM_', '   '],
      },
    });
    // 非法白名单
    const invalid = normalizeEvalSettings({ envPassthrough: 'all' });

    expect(settings.envPassthrough).toEqual({
      names: ['ST_AGENT'],
      prefixes: ['ATRIUM_'],
    });
    expect(invalid.envPassthrough).toEqual(DEFAULT_EVAL_SETTINGS.envPassthrough);
  });

  it('语言归一化仅接受 python，其余回落 js', () => {
    expect(normalizeEvalSettingsLanguage('python')).toBe('python');
    expect(normalizeEvalSettingsLanguage('js')).toBe('js');
    expect(normalizeEvalSettingsLanguage('ruby')).toBe('js');
    expect(normalizeEvalSettingsLanguage(undefined)).toBe('js');
  });
});
