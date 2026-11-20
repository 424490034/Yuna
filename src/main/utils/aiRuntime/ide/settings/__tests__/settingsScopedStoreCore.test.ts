// info 作用域设置存储：分层写入校验、归一值解析、就近解析、快照替换与订阅通知
import { clearSettingsForTests, registerSetting, type SettingHandle } from '../settingsRegistryCore';
import { createScopedSettingsStore } from '../settingsScopedStoreCore';

// info 注册并返回设置句柄
function makeHandle(id: string, type: 'boolean' | 'enum' | 'string' = 'boolean'): SettingHandle {
  if (type === 'enum') {
    return registerSetting({ id, type, default: 'off', enumValues: ['off', 'on'] });
  }
  if (type === 'string') {
    return registerSetting({ id, type, default: '' });
  }
  return registerSetting({ id, type, default: false });
}

beforeEach(() => {
  clearSettingsForTests();
});

describe('settingsScopedStoreCore', () => {
  it('路径作用域覆盖项目层，项目层覆盖用户层', async () => {
    const handle = makeHandle('a.flag');
    const store = createScopedSettingsStore({ platform: 'linux' });
    store.set({ handle, value: false, layer: 'user' });
    store.set({ handle, value: true, layer: 'project' });
    store.set({ handle, value: false, layer: 'path', paths: ['/ws/pkg'] });
    expect(await store.resolve({ handle, cwd: '/ws/pkg/src' })).toMatchObject({
      matched: true,
      value: false,
      provenance: 'path',
    });
    expect(await store.resolve({ handle, cwd: '/ws/other' })).toMatchObject({
      matched: true,
      value: true,
      provenance: 'project',
    });
  });

  it('多条路径作用域按长度就近覆盖', async () => {
    const handle = makeHandle('a.mode', 'enum');
    const store = createScopedSettingsStore({ platform: 'linux' });
    store.set({ handle, value: 'on', layer: 'path', paths: ['/ws'] });
    store.set({ handle, value: 'off', layer: 'path', paths: ['/ws/pkg'] });
    expect((await store.resolve({ handle, cwd: '/ws/pkg' })).value).toBe('off');
  });

  it('非法写入抛错且不改变已有层', async () => {
    const handle = makeHandle('a.mode', 'enum');
    const store = createScopedSettingsStore({ platform: 'linux' });
    store.set({ handle, value: 'on', layer: 'project' });
    expect(() => store.set({ handle, value: 'bad', layer: 'project' })).toThrow();
    expect((await store.resolve({ handle, cwd: '/ws' })).value).toBe('on');
  });

  it('写入前执行归一化并保存归一值', async () => {
    const handle = registerSetting({
      id: 'a.mode',
      type: 'enum',
      default: 'off',
      enumValues: ['off', 'on'],
      normalize: (value) => (typeof value === 'string' ? value.trim().toLowerCase() : value),
    });
    const store = createScopedSettingsStore({ platform: 'linux' });
    store.set({ handle, value: '  ON  ', layer: 'project' });
    expect(store.getLayers().project['a.mode']).toBe('on');
    expect((await store.resolve({ handle, cwd: '/ws' })).value).toBe('on');
  });

  it('字符串命令值先归一化再解析', async () => {
    const handle = registerSetting({
      id: 'a.cmd',
      type: 'string',
      default: '',
      normalize: (value) => (typeof value === 'string' ? value.trim() : value),
    });
    const seen: string[] = [];
    const store = createScopedSettingsStore({
      platform: 'linux',
      resolveCommand: async (value) => {
        seen.push(value);
        return 'resolved';
      },
    });
    store.set({ handle, value: '  !echo hi  ', layer: 'project' });
    expect((await store.resolve({ handle, cwd: '/ws' })).value).toBe('resolved');
    expect(seen).toEqual(['!echo hi']);
  });

  it('凭证值不执行命令解析', async () => {
    const handle = registerSetting({ id: 'a.secret', type: 'string', default: '', credential: true });
    const resolver = jest.fn(async () => 'secret');
    const store = createScopedSettingsStore({ platform: 'linux', resolveCommand: resolver });
    store.set({ handle, value: '!op read item', layer: 'project' });
    expect((await store.resolve({ handle, cwd: '/ws' })).value).toBe('!op read item');
    expect(resolver).not.toHaveBeenCalled();
  });

  it('命令解析失败时回退默认值', async () => {
    const handle = registerSetting({ id: 'a.cmd', type: 'string', default: 'fallback' });
    const store = createScopedSettingsStore({
      platform: 'linux',
      resolveCommand: async () => undefined,
    });
    store.set({ handle, value: '!echo hi', layer: 'project' });
    expect(await store.resolve({ handle, cwd: '/ws' })).toMatchObject({
      matched: true,
      value: 'fallback',
      provenance: 'project',
    });
  });

  it('快照替换递增版本并通知订阅者', async () => {
    const handle = makeHandle('a.flag');
    const store = createScopedSettingsStore({ platform: 'linux' });
    const revisions: number[] = [];
    store.subscribe(() => revisions.push(store.revision()));
    store.set({ handle, value: true, layer: 'project' });
    store.applySnapshot({ user: {}, project: { 'a.flag': false }, scopes: [] });
    expect(revisions).toEqual([1, 2]);
    expect((await store.resolve({ handle, cwd: '/ws' })).value).toBe(false);
  });

  it('相对路径与大小写差异归并为同一作用域且数组不双追加', async () => {
    const handle = registerSetting({ id: 'a.list', type: 'array', default: [] });
    const store = createScopedSettingsStore({ platform: 'win32', workspaceRoot: 'C:\\ws' });
    store.set({ handle, value: ['a'], layer: 'path', paths: ['src'] });
    store.set({ handle, value: ['b'], layer: 'path', paths: ['SRC'] });
    store.set({ handle, value: ['c'], layer: 'path', paths: ['src\\'] });
    expect(store.getLayers().scopes).toHaveLength(1);
    expect((await store.resolve({ handle, cwd: 'C:\\ws\\src\\file' })).value).toEqual(['c']);
  });

  it('写入时归并快照中的重复作用域条目', async () => {
    const handle = registerSetting({ id: 'a.list', type: 'array', default: [] });
    const store = createScopedSettingsStore({
      platform: 'win32',
      workspaceRoot: 'C:\\ws',
      initial: {
        user: {},
        project: {},
        scopes: [
          { paths: ['C:\\ws\\src'], values: { 'a.list': ['a'] } },
          { paths: ['c:/WS/SRC/'], values: { 'a.list': ['b'] } },
        ],
      },
    });
    store.set({ handle, value: ['c'], layer: 'path', paths: ['src'] });
    expect(store.getLayers().scopes).toHaveLength(1);
    expect((await store.resolve({ handle, cwd: 'C:\\ws\\src\\file' })).value).toEqual(['c']);
  });

  it('数组封闭词表写入拒绝未知条目且不改变层', () => {
    const handle = registerSetting({
      id: 'a.segments',
      type: 'array',
      default: [],
      items: { values: ['a', 'b'], label: 'segment' },
    });
    const store = createScopedSettingsStore({ platform: 'linux' });
    expect(() =>
      store.set({ handle, value: ['a', 'c'], layer: 'project' }),
    ).toThrow(/unknown segments: c/);
    expect(store.getLayers().project['a.segments']).toBeUndefined();
    store.set({ handle, value: ['a', 'b'], layer: 'project' });
    expect(store.getLayers().project['a.segments']).toEqual(['a', 'b']);
  });

  it('并发写入后解析结果与最后一次写入一致', async () => {
    const handle = makeHandle('a.flag');
    const store = createScopedSettingsStore({ platform: 'linux' });
    await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        Promise.resolve().then(() => store.set({ handle, value: index % 2 === 0, layer: 'project' })),
      ),
    );
    expect((await store.resolve({ handle, cwd: '/ws' })).value).toBe(false);
    expect(store.getLayers().project).toEqual({ 'a.flag': false });
  });
});
