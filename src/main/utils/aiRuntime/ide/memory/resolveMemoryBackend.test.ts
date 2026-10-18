import { readMemoryBackendId, resolveMemoryBackend } from './resolveMemoryBackend';
import { MemoryRuntimeCore } from './memoryRuntimeCore';
import { registerCoreSettings } from '../settings/defaultSettingsCatalogCore';
import { lookupSetting } from '../settings/settingsRegistryCore';

describe('resolveMemoryBackend', () => {
  it('分派 off / local / mnemopi；未知回落 off', () => {
    expect(resolveMemoryBackend(undefined).id).toBe('off');
    expect(resolveMemoryBackend({ 'memory.backend': 'off' }).id).toBe('off');
    expect(resolveMemoryBackend({ 'memory.backend': 'local' }).id).toBe('local');
    expect(resolveMemoryBackend({ 'memory.backend': 'mnemopi' }).id).toBe('mnemopi');
    expect(resolveMemoryBackend({ 'memory.backend': 'hindsight' }).id).toBe('off');
    expect(resolveMemoryBackend({ 'memory.backend': 'bogus' }).id).toBe('off');
  });

  it('readMemoryBackendId：兼容嵌套 memory.backend', () => {
    expect(readMemoryBackendId({ memory: { backend: 'local' } })).toBe('local');
    expect(readMemoryBackendId({ memory: { backend: 'nope' } })).toBe('off');
  });

  it('memory.backend 注册为 enum（default off）', () => {
    registerCoreSettings();
    const def = lookupSetting('memory.backend');
    expect(def?.type).toBe('enum');
    expect(def?.default).toBe('off');
    expect(def?.enumValues).toContain('mnemopi');
  });

  it('MemoryRuntimeCore 门面按设置选择后端', () => {
    expect(new MemoryRuntimeCore({ 'memory.backend': 'mnemopi' }).id).toBe('mnemopi');
    expect(new MemoryRuntimeCore(undefined).id).toBe('off');
  });
});
