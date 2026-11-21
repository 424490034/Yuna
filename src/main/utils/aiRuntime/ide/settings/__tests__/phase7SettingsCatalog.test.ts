import { DEFAULT_PHASE7_CAPABILITY_SETTINGS } from '../../../../../../shared/ide/capabilityPhase7Settings';
import { registerCoreSettings } from '../defaultSettingsCatalogCore';
import { clearSettingsForTests, lookupSetting } from '../settingsRegistryCore';

beforeEach(() => {
  clearSettingsForTests();
});

describe('phase7SettingsCatalog', () => {
  it('注册全部七期能力设置叶子键', () => {
    registerCoreSettings();
    const ids = [
      'phase7.eval.enabled',
      'phase7.eval.language',
      'phase7.eval.perCellTimeoutMs',
      'phase7.eval.totalBudgetMs',
      'phase7.eval.maxCells',
      'phase7.eval.maxToolCalls',
      'phase7.eval.memoryLimitBytes',
      'phase7.webkit.installPolicy',
      'phase7.webkit.updatePolicy',
      'phase7.webkit.allowDowngrade',
      'phase7.proTools.enabled',
      'phase7.downloads.maxBytes',
      'phase7.downloads.concurrency',
      'phase7.downloads.timeoutMs',
      'phase7.predict.enabled',
      'phase7.predict.engine',
      'phase7.tiny.cacheMaxBytes',
      'phase7.tiny.networkEnabled',
      'phase7.spotlight.enabled',
      'phase7.ovnfs.enabled',
      'phase7.ovnfs.backend',
    ];
    for (const id of ids) {
      const setting = lookupSetting(id);
      expect(setting).toBeDefined();
      expect(setting?.definition.description?.trim().length).toBeGreaterThan(0);
      expect(setting?.type).not.toBeUndefined();
    }
  });

  it('默认值与共享契约保持一致且均为关闭/安全档', () => {
    registerCoreSettings();
    const defaults = DEFAULT_PHASE7_CAPABILITY_SETTINGS;
    expect(lookupSetting('phase7.eval.enabled')?.default).toBe(defaults.eval.enabled);
    expect(lookupSetting('phase7.eval.language')?.default).toBe(defaults.eval.language);
    expect(lookupSetting('phase7.eval.perCellTimeoutMs')?.default).toBe(
      defaults.eval.perCellTimeoutMs,
    );
    expect(lookupSetting('phase7.eval.totalBudgetMs')?.default).toBe(defaults.eval.totalBudgetMs);
    expect(lookupSetting('phase7.eval.maxCells')?.default).toBe(defaults.eval.maxCells);
    expect(lookupSetting('phase7.eval.maxToolCalls')?.default).toBe(defaults.eval.maxToolCalls);
    expect(lookupSetting('phase7.eval.memoryLimitBytes')?.default).toBe(
      defaults.eval.memoryLimitBytes,
    );
    expect(lookupSetting('phase7.webkit.installPolicy')?.default).toBe(
      defaults.webkit.installPolicy,
    );
    expect(lookupSetting('phase7.webkit.updatePolicy')?.default).toBe(
      defaults.webkit.updatePolicy,
    );
    expect(lookupSetting('phase7.webkit.allowDowngrade')?.default).toBe(false);
    expect(lookupSetting('phase7.proTools.enabled')?.default).toBe(false);
    expect(lookupSetting('phase7.downloads.maxBytes')?.default).toBe(defaults.downloads.maxBytes);
    expect(lookupSetting('phase7.downloads.concurrency')?.default).toBe(
      defaults.downloads.concurrency,
    );
    expect(lookupSetting('phase7.downloads.timeoutMs')?.default).toBe(
      defaults.downloads.timeoutMs,
    );
    expect(lookupSetting('phase7.predict.enabled')?.default).toBe(false);
    expect(lookupSetting('phase7.predict.engine')?.default).toBe(defaults.predict.engine);
    expect(lookupSetting('phase7.tiny.cacheMaxBytes')?.default).toBe(defaults.tiny.cacheMaxBytes);
    expect(lookupSetting('phase7.tiny.networkEnabled')?.default).toBe(false);
    expect(lookupSetting('phase7.spotlight.enabled')?.default).toBe(false);
    expect(lookupSetting('phase7.ovnfs.enabled')?.default).toBe(false);
    expect(lookupSetting('phase7.ovnfs.backend')?.default).toBe('worktree');
  });

  it('枚举项声明封闭取值并拒绝未知值', () => {
    registerCoreSettings();
    expect(lookupSetting('phase7.eval.language')?.enumValues).toEqual(['js', 'python']);
    expect(lookupSetting('phase7.webkit.installPolicy')?.enumValues).toEqual([
      'manual',
      'on-demand',
    ]);
    expect(lookupSetting('phase7.webkit.updatePolicy')?.enumValues).toEqual([
      'manual',
      'notify',
      'auto',
    ]);
    expect(lookupSetting('phase7.predict.engine')?.enumValues).toEqual([
      'auto',
      'ngram',
      'smollm',
      'apple',
    ]);
    expect(lookupSetting('phase7.ovnfs.backend')?.enumValues).toEqual(['worktree', 'ovnfs']);
    expect(() => lookupSetting('phase7.eval.language')?.parse('ruby')).toThrow();
    expect(() => lookupSetting('phase7.ovnfs.backend')?.parse('remote')).toThrow();
  });

  it('数值项归一钳制且损坏值回落默认', () => {
    registerCoreSettings();
    const defaults = DEFAULT_PHASE7_CAPABILITY_SETTINGS;
    expect(lookupSetting('phase7.eval.perCellTimeoutMs')?.definition.normalize?.(10)).toBe(100);
    expect(lookupSetting('phase7.eval.totalBudgetMs')?.definition.normalize?.(99_999_999)).toBe(
      3_600_000,
    );
    expect(
      lookupSetting('phase7.eval.perCellTimeoutMs')?.definition.normalize?.('broken'),
    ).toBe(defaults.eval.perCellTimeoutMs);
    expect(lookupSetting('phase7.downloads.concurrency')?.definition.normalize?.(0)).toBe(1);
    expect(lookupSetting('phase7.downloads.concurrency')?.definition.normalize?.(99)).toBe(16);
    expect(lookupSetting('phase7.downloads.timeoutMs')?.definition.normalize?.(1)).toBe(1_000);
    expect(lookupSetting('phase7.tiny.cacheMaxBytes')?.definition.normalize?.(0)).toBe(1);
    expect(lookupSetting('phase7.tiny.cacheMaxBytes')?.definition.normalize?.(null)).toBe(
      defaults.tiny.cacheMaxBytes,
    );
  });
});
