// info 作用域设置存储：分层写入校验、就近解析、快照替换与订阅通知
import { clearSettingsForTests, registerSetting, type SettingHandle } from '../settingsRegistryCore';
import { createScopedSettingsStore } from '../settingsScopedStoreCore';

// info 注册并返回设置句柄
function makeHandle(id: string, type: 'boolean' | 'enum' = 'boolean'): SettingHandle {
  return type === 'enum'
    ? registerSetting({ id, type, default: 'off', enumValues: ['off', 'on'] })
    : registerSetting({ id, type, default: false });
}

beforeEach(() => {
  clearSettingsForTests();
});

describe('settingsScopedStoreCore', () => {
  it('路径作用域覆盖项目层，项目层覆盖用户层', () => {
    const handle = makeHandle('a.flag');
    const store = createScopedSettingsStore({ platform: 'linux' });
    store.set({ handle, value: false, layer: 'user' });
    store.set({ handle, value: true, layer: 'project' });
    store.set({ handle, value: false, layer: 'path', paths: ['/ws/pkg'] });
    expect(store.resolve({ handle, cwd: '/ws/pkg/src' })).toMatchObject({ matched: true, value: false, provenance: 'path' });
    expect(store.resolve({ handle, cwd: '/ws/other' })).toMatchObject({ matched: true, value: true, provenance: 'project' });
  });

  it('多条路径作用域按长度就近覆盖', () => {
    const handle = makeHandle('a.mode', 'enum');
    const store = createScopedSettingsStore({ platform: 'linux' });
    store.set({ handle, value: 'on', layer: 'path', paths: ['/ws'] });
    store.set({ handle, value: 'off', layer: 'path', paths: ['/ws/pkg'] });
    expect(store.resolve({ handle, cwd: '/ws/pkg' }).value).toBe('off');
  });

  it('非法写入抛错且不改变已有层', () => {
    const handle = makeHandle('a.mode', 'enum');
    const store = createScopedSettingsStore({ platform: 'linux' });
    store.set({ handle, value: 'on', layer: 'project' });
    expect(() => store.set({ handle, value: 'bad', layer: 'project' })).toThrow();
    expect(store.resolve({ handle, cwd: '/ws' }).value).toBe('on');
  });

  it('快照替换递增版本并通知订阅者', () => {
    const handle = makeHandle('a.flag');
    const store = createScopedSettingsStore({ platform: 'linux' });
    const revisions: number[] = [];
    store.subscribe(() => revisions.push(store.revision()));
    store.set({ handle, value: true, layer: 'project' });
    store.applySnapshot({ user: {}, project: { 'a.flag': false }, scopes: [] });
    expect(revisions).toEqual([1, 2]);
    expect(store.resolve({ handle, cwd: '/ws' }).value).toBe(false);
  });

  it('并发写入后解析结果与最后一次写入一致', async () => {
    const handle = makeHandle('a.flag');
    const store = createScopedSettingsStore({ platform: 'linux' });
    await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        Promise.resolve().then(() => store.set({ handle, value: index % 2 === 0, layer: 'project' })),
      ),
    );
    expect(store.resolve({ handle, cwd: '/ws' }).value).toBe(false);
    expect(store.getLayers().project).toEqual({ 'a.flag': false });
  });
});
