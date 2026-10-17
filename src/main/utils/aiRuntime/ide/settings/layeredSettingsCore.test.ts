// info 分层读取器：六层优先级 + provenance 判定
import { registerSetting, lookupSetting, clearSettingsForTests } from './settingsRegistryCore';
import { createLayeredSettings } from './layeredSettingsCore';

// info 每个用例前清空注册表
beforeEach(() => {
  clearSettingsForTests();
});

describe('layeredSettingsCore', () => {
  it('global 层设值后 get 返回该值且 provenance=global', () => {
    registerSetting({ id: 'a.flag', type: 'boolean', default: false });
    const settings = createLayeredSettings();
    const handle = lookupSetting('a.flag');
    if (!handle) throw new Error('handle missing');
    settings.set(handle, true, 'global');
    expect(settings.get(handle)).toBe(true);
    expect(settings.provenance(handle)).toBe('global');
  });

  it('runtime override 优先于 global', () => {
    registerSetting({ id: 'a.flag', type: 'boolean', default: false });
    const settings = createLayeredSettings();
    const handle = lookupSetting('a.flag');
    if (!handle) throw new Error('handle missing');
    settings.set(handle, true, 'global');
    settings.override(handle, false);
    expect(settings.get(handle)).toBe(false);
    expect(settings.provenance(handle)).toBe('runtime');
  });

  it('clearOverride 后回落 global', () => {
    registerSetting({ id: 'a.flag', type: 'boolean', default: false });
    const settings = createLayeredSettings();
    const handle = lookupSetting('a.flag');
    if (!handle) throw new Error('handle missing');
    settings.set(handle, true, 'global');
    settings.override(handle, false);
    settings.clearOverride(handle);
    expect(settings.get(handle)).toBe(true);
    expect(settings.provenance(handle)).toBe('global');
  });

  it('无任何层时返回 default 且 provenance=default', () => {
    registerSetting({ id: 'a.flag', type: 'boolean', default: true });
    const settings = createLayeredSettings();
    const handle = lookupSetting('a.flag');
    if (!handle) throw new Error('handle missing');
    expect(settings.get(handle)).toBe(true);
    expect(settings.provenance(handle)).toBe('default');
  });

  it('env 层优先于全部持久层且 layered 忽略 env', () => {
    registerSetting({ id: 'a.flag', type: 'boolean', default: false });
    const settings = createLayeredSettings({ readEnv: () => 'true' });
    const handle = lookupSetting('a.flag');
    if (!handle) throw new Error('handle missing');
    settings.set(handle, false, 'global');
    expect(settings.get(handle)).toBe(true);
    expect(settings.provenance(handle)).toBe('env');
    expect(settings.layered(handle)).toBe(false);
  });

  it('project 层优先于 global', () => {
    registerSetting({ id: 'a.flag', type: 'boolean', default: false });
    const settings = createLayeredSettings();
    const handle = lookupSetting('a.flag');
    if (!handle) throw new Error('handle missing');
    settings.set(handle, false, 'global');
    settings.set(handle, true, 'project');
    expect(settings.get(handle)).toBe(true);
    expect(settings.provenance(handle)).toBe('project');
  });

  it('initialGlobal 水合全局层（磁盘真源）', () => {
    registerSetting({ id: 'a.flag', type: 'boolean', default: false });
    const settings = createLayeredSettings({ initialGlobal: new Map([['a.flag', true]]) });
    const handle = lookupSetting('a.flag');
    if (!handle) throw new Error('handle missing');
    expect(settings.get(handle)).toBe(true);
    expect(settings.provenance(handle)).toBe('global');
  });

  it('global 写入触发 persistGlobal 回调（其余层不触发）', () => {
    registerSetting({ id: 'a.flag', type: 'boolean', default: false });
    const persisted: Array<[string, unknown]> = [];
    const settings = createLayeredSettings({ persistGlobal: (id, value) => persisted.push([id, value]) });
    const handle = lookupSetting('a.flag');
    if (!handle) throw new Error('handle missing');
    settings.set(handle, true, 'global');
    settings.override(handle, false);
    settings.set(handle, false, 'project');
    expect(persisted).toEqual([['a.flag', true]]);
  });

  it('unset 移除全部层后回落 default', () => {
    registerSetting({ id: 'a.flag', type: 'boolean', default: true });
    const settings = createLayeredSettings();
    const handle = lookupSetting('a.flag');
    if (!handle) throw new Error('handle missing');
    settings.set(handle, false, 'global');
    settings.override(handle, false);
    settings.unset(handle);
    expect(settings.provenance(handle)).toBe('default');
  });
});
