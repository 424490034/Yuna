import { StoreStorageKey } from '../../../../../consts';
import { DEFAULT_PHASE7_CAPABILITY_SETTINGS } from '../../../../../../shared/ide/capabilityPhase7Settings';
import { getIdeYunaSettingsStore } from '../../chat/ideYunaSettingsStore';
import { readBrowserEngineMode, readCapabilitySettings } from '../capabilitySettingsCore';

/** 写入 IDE Yuna 设置存储根键（测试夹具） */
function writeStoredRoot(root: unknown): void {
  getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, root);
}

/** 清理 IDE Yuna 设置存储根键（测试夹具） */
function clearStoredRoot(): void {
  getIdeYunaSettingsStore().delete(StoreStorageKey.IdeYunaSettingsStore);
}

describe('capabilitySettingsCore', () => {
  afterEach(() => {
    clearStoredRoot();
  });

  it('存储缺失时回落默认设置', () => {
    clearStoredRoot();
    expect(readCapabilitySettings()).toEqual({
      browserEngine: 'builtin',
      externalBrowserMode: 'auto',
      useDedicatedProfile: false,
      relayBrowser: 'auto',
      phase7: DEFAULT_PHASE7_CAPABILITY_SETTINGS,
    });
  });

  it('读取结果始终是合法形状', () => {
    const settings = readCapabilitySettings();
    expect(['builtin', 'external']).toContain(settings.browserEngine);
    expect(Object.prototype.hasOwnProperty.call(settings, 'computerEnabled')).toBe(false);
  });

  it('读取已写入的外置引擎设置并忽略旧电脑操作键', () => {
    writeStoredRoot({ capabilities: { browserEngine: 'external', computerEnabled: true } });
    expect(readBrowserEngineMode()).toBe('external');
    const settings = readCapabilitySettings() as unknown as Record<string, unknown>;
    expect(Object.prototype.hasOwnProperty.call(settings, 'computerEnabled')).toBe(false);
  });

  it('能力域非法值回落默认（引擎内置）', () => {
    writeStoredRoot({ capabilities: { browserEngine: 'remote', computerEnabled: 'yes' } });
    expect(readCapabilitySettings()).toEqual({
      browserEngine: 'builtin',
      externalBrowserMode: 'auto',
      useDedicatedProfile: false,
      relayBrowser: 'auto',
      phase7: DEFAULT_PHASE7_CAPABILITY_SETTINGS,
    });
  });

  it('存储根为非对象时回落默认设置', () => {
    writeStoredRoot('broken');
    expect(readCapabilitySettings()).toEqual({
      browserEngine: 'builtin',
      externalBrowserMode: 'auto',
      useDedicatedProfile: false,
      relayBrowser: 'auto',
      phase7: DEFAULT_PHASE7_CAPABILITY_SETTINGS,
    });
  });
});
