import { DEFAULT_PHASE7_CAPABILITY_SETTINGS } from '../capabilityPhase7Settings';
import {
  clampPhase7Int,
  normalizePhase7CapabilitySettings,
} from '../capabilityPhase7Normalize';
import {
  DEFAULT_CAPABILITY_SETTINGS,
  normalizeCapabilitySettings,
} from '../capabilitySettings';

describe('capabilityPhase7Settings', () => {
  it('缺省与损坏输入回落安全的默认设置', () => {
    expect(normalizePhase7CapabilitySettings(undefined)).toEqual(
      DEFAULT_PHASE7_CAPABILITY_SETTINGS,
    );
    expect(normalizePhase7CapabilitySettings(null)).toEqual(DEFAULT_PHASE7_CAPABILITY_SETTINGS);
    expect(normalizePhase7CapabilitySettings([])).toEqual(DEFAULT_PHASE7_CAPABILITY_SETTINGS);
    expect(normalizePhase7CapabilitySettings('broken')).toEqual(
      DEFAULT_PHASE7_CAPABILITY_SETTINGS,
    );
    expect(normalizePhase7CapabilitySettings(42)).toEqual(DEFAULT_PHASE7_CAPABILITY_SETTINGS);
  });

  it('默认值全部为关闭或安全档，不改变既有能力默认', () => {
    const defaults = DEFAULT_PHASE7_CAPABILITY_SETTINGS;
    expect(defaults.eval.enabled).toBe(false);
    expect(defaults.eval.language).toBe('js');
    expect(defaults.webkit.installPolicy).toBe('manual');
    expect(defaults.webkit.updatePolicy).toBe('manual');
    expect(defaults.webkit.allowDowngrade).toBe(false);
    expect(defaults.proTools.enabled).toBe(false);
    expect(defaults.predict.enabled).toBe(false);
    expect(defaults.predict.engine).toBe('auto');
    expect(defaults.tiny.networkEnabled).toBe(false);
    expect(defaults.spotlight.enabled).toBe(false);
    expect(defaults.ovnfs.enabled).toBe(false);
    expect(defaults.ovnfs.backend).toBe('worktree');
    expect(DEFAULT_CAPABILITY_SETTINGS.browserEngine).toBe('builtin');
    expect(DEFAULT_CAPABILITY_SETTINGS.externalBrowserMode).toBe('auto');
    expect(DEFAULT_CAPABILITY_SETTINGS.computerEnabled).toBe(false);
  });

  it('数值字段按边界钳制并向下取整', () => {
    const result = normalizePhase7CapabilitySettings({
      eval: { perCellTimeoutMs: 50, totalBudgetMs: 99_999_999, maxCells: 2.9, maxToolCalls: -1 },
      downloads: { maxBytes: 0, concurrency: 99, timeoutMs: 1 },
      tiny: { cacheMaxBytes: 9 * 1024 * 1024 * 1024 },
    });
    expect(result.eval.perCellTimeoutMs).toBe(100);
    expect(result.eval.totalBudgetMs).toBe(3_600_000);
    expect(result.eval.maxCells).toBe(2);
    expect(result.eval.maxToolCalls).toBe(0);
    expect(result.eval.memoryLimitBytes).toBe(
      DEFAULT_PHASE7_CAPABILITY_SETTINGS.eval.memoryLimitBytes,
    );
    expect(result.downloads.maxBytes).toBe(1);
    expect(result.downloads.concurrency).toBe(16);
    expect(result.downloads.timeoutMs).toBe(1_000);
    expect(result.tiny.cacheMaxBytes).toBe(8 * 1024 * 1024 * 1024);
  });

  it('clampPhase7Int 对非法输入回落默认值', () => {
    expect(clampPhase7Int('x', 7, 1, 10)).toBe(7);
    expect(clampPhase7Int(Number.NaN, 7, 1, 10)).toBe(7);
    expect(clampPhase7Int(Number.POSITIVE_INFINITY, 7, 1, 10)).toBe(7);
    expect(clampPhase7Int(3.9, 7, 1, 10)).toBe(3);
    expect(clampPhase7Int(-5, 7, 1, 10)).toBe(1);
  });

  it('枚举非法值与布尔非布尔值回落安全默认', () => {
    const result = normalizePhase7CapabilitySettings({
      eval: { enabled: 'yes', language: 'ruby' },
      webkit: { installPolicy: 'auto', updatePolicy: 'sometimes', allowDowngrade: 'true' },
      proTools: { enabled: 1 },
      predict: { enabled: 'true', engine: 'gpt' },
      tiny: { networkEnabled: 'no' },
      spotlight: { enabled: [] },
      ovnfs: { enabled: 'on', backend: 'remote' },
    });
    expect(result.eval.enabled).toBe(false);
    expect(result.eval.language).toBe('js');
    expect(result.webkit.installPolicy).toBe('manual');
    expect(result.webkit.updatePolicy).toBe('manual');
    expect(result.webkit.allowDowngrade).toBe(false);
    expect(result.proTools.enabled).toBe(false);
    expect(result.predict.enabled).toBe(false);
    expect(result.predict.engine).toBe('auto');
    expect(result.tiny.networkEnabled).toBe(false);
    expect(result.spotlight.enabled).toBe(false);
    expect(result.ovnfs.enabled).toBe(false);
    expect(result.ovnfs.backend).toBe('worktree');
  });

  it('保留合法显式值并忽略未知字段', () => {
    const result = normalizePhase7CapabilitySettings({
      unknownSection: { anything: true },
      eval: { enabled: true, language: 'python', maxCells: 8, unknown: 1 },
      webkit: { installPolicy: 'on-demand', updatePolicy: 'auto', allowDowngrade: true },
      proTools: { enabled: true },
      downloads: { maxBytes: 2048, concurrency: 2, timeoutMs: 60_000 },
      predict: { enabled: true, engine: 'smollm' },
      tiny: { cacheMaxBytes: 4096, networkEnabled: true },
      spotlight: { enabled: true },
      ovnfs: { enabled: true, backend: 'ovnfs' },
    });
    expect(result).toEqual({
      eval: { ...DEFAULT_PHASE7_CAPABILITY_SETTINGS.eval, enabled: true, language: 'python', maxCells: 8 },
      webkit: { installPolicy: 'on-demand', updatePolicy: 'auto', allowDowngrade: true },
      proTools: { enabled: true },
      downloads: { maxBytes: 2048, concurrency: 2, timeoutMs: 60_000 },
      predict: { enabled: true, engine: 'smollm' },
      tiny: { cacheMaxBytes: 4096, networkEnabled: true },
      spotlight: { enabled: true },
      ovnfs: { enabled: true, backend: 'ovnfs' },
    });
    expect(Object.keys(result)).not.toContain('unknownSection');
    expect(Object.keys(result.eval)).not.toContain('unknown');
  });

  it('组合设置向后兼容旧文件并补齐 phase7 默认段', () => {
    const result = normalizeCapabilitySettings({
      browserEngine: 'external',
      externalBrowserMode: 'dedicated',
      computerEnabled: true,
    });
    expect(result.browserEngine).toBe('external');
    expect(result.externalBrowserMode).toBe('dedicated');
    expect(result.computerEnabled).toBe(true);
    expect(result.phase7).toEqual(DEFAULT_PHASE7_CAPABILITY_SETTINGS);
  });
});
