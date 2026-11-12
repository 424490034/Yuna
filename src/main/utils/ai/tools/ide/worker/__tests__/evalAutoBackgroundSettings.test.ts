// info eval 自动转后台设置测试：默认开启、阈值覆盖、非法阈值回落与键隔离

import {
  EVAL_AUTO_BACKGROUND_ENABLED_DEFAULT,
  EVAL_AUTO_BACKGROUND_THRESHOLD_MS_DEFAULT,
  mergeSessionSettingsOverrides,
  resolveEvalAutoBackgroundEnabled,
  resolveEvalAutoBackgroundSettings,
  resolveEvalAutoBackgroundThresholdMs,
} from '../evalAutoBackgroundSettings';

describe('eval 自动转后台设置', () => {
  it('未提供覆盖时默认开启且阈值为 30 秒', () => {
    expect(EVAL_AUTO_BACKGROUND_ENABLED_DEFAULT).toBe(true);
    expect(EVAL_AUTO_BACKGROUND_THRESHOLD_MS_DEFAULT).toBe(30_000);
    expect(resolveEvalAutoBackgroundEnabled()).toBe(true);
    expect(resolveEvalAutoBackgroundThresholdMs()).toBe(30_000);
  });

  it('阈值覆盖生效且向下取整', () => {
    expect(resolveEvalAutoBackgroundThresholdMs({ thresholdMs: 5_500.9 })).toBe(5_500);
  });

  it('显式关闭开关优先于默认值', () => {
    expect(resolveEvalAutoBackgroundEnabled({ enabled: false })).toBe(false);
    expect(resolveEvalAutoBackgroundSettings({ enabled: false })).toMatchObject({
      'eval.autoBackground.enabled': false,
    });
  });

  it('非法阈值回落到默认值', () => {
    expect(resolveEvalAutoBackgroundThresholdMs({ thresholdMs: 0 })).toBe(30_000);
    expect(resolveEvalAutoBackgroundThresholdMs({ thresholdMs: -1 })).toBe(30_000);
    expect(resolveEvalAutoBackgroundThresholdMs({ thresholdMs: Number.NaN })).toBe(30_000);
    expect(resolveEvalAutoBackgroundThresholdMs({ thresholdMs: Number.POSITIVE_INFINITY })).toBe(30_000);
  });

  it('只生成 eval 自动转后台键，不误开 task.perCallModel', () => {
    const settings = resolveEvalAutoBackgroundSettings();
    expect(settings).toEqual({
      'eval.autoBackground.enabled': true,
      'eval.autoBackground.thresholdMs': 30_000,
    });
    expect(settings).not.toHaveProperty('task.perCallModel');
  });

  it('合并会话覆盖时保留 lsp.* 键并追加 eval 键', () => {
    const merged = mergeSessionSettingsOverrides(
      { 'lsp.enabled': false },
      { thresholdMs: 8_000 },
    );
    expect(merged).toEqual({
      'lsp.enabled': false,
      'eval.autoBackground.enabled': true,
      'eval.autoBackground.thresholdMs': 8_000,
    });
  });
});
