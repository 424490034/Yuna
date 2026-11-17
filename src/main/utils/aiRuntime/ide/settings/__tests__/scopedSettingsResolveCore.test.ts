// info 分层解析：默认 < 用户 < 项目 < 路径作用域，归一校验、命令值解析与非法值告警
import { registerSetting, lookupSetting, clearSettingsForTests, type SettingHandle } from '../settingsRegistryCore';
import { createSettingsWarnSink, resolveScopedSettingValue } from '../scopedSettingsResolveCore';
import type { SettingsFileLayers } from '../settingsScopeTypes';

/** 注册并取出设置句柄 */
function takeHandle(id: string): SettingHandle {
  const handle = lookupSetting(id);
  if (!handle) {
    throw new Error(`missing handle: ${id}`);
  }
  return handle;
}

/** 构造仅含给定作用域的层快照 */
function layersOf(input: Partial<SettingsFileLayers>): SettingsFileLayers {
  return { user: {}, project: {}, scopes: [], ...input };
}

beforeEach(() => {
  clearSettingsForTests();
});

describe('scopedSettingsResolveCore', () => {
  it('项目层覆盖用户层，路径作用域覆盖项目层', async () => {
    registerSetting({ id: 'a.flag', type: 'boolean', default: false });
    const handle = takeHandle('a.flag');
    const result = await resolveScopedSettingValue({
      handle,
      cwd: '/ws/pkg/src',
      platform: 'linux',
      layers: layersOf({
        user: { 'a.flag': false },
        project: { 'a.flag': true },
        scopes: [{ paths: ['/ws/pkg'], values: { 'a.flag': false } }],
      }),
    });
    expect(result).toMatchObject({ matched: true, value: false, provenance: 'path' });
  });

  it('env 覆盖全部持久层，provenance=env', async () => {
    registerSetting({ id: 'a.flag', type: 'boolean', default: false, env: 'YUAN_SCOPED_FLAG' });
    const result = await resolveScopedSettingValue({
      handle: takeHandle('a.flag'),
      cwd: '/ws',
      platform: 'linux',
      env: { YUAN_SCOPED_FLAG: 'true' },
      layers: layersOf({ project: { 'a.flag': false } }),
    });
    expect(result).toMatchObject({ matched: true, value: true, provenance: 'env' });
  });

  it('未声明 env 时保持分层结果不变', async () => {
    registerSetting({ id: 'a.flag', type: 'boolean', default: false, env: 'YUAN_SCOPED_FLAG_2' });
    const result = await resolveScopedSettingValue({
      handle: takeHandle('a.flag'),
      cwd: '/ws',
      platform: 'linux',
      env: {},
      layers: layersOf({ project: { 'a.flag': true } }),
    });
    expect(result).toMatchObject({ matched: true, value: true, provenance: 'project' });
  });

  it('无任何层值时返回 matched=false 由调用方回退默认值', async () => {
    registerSetting({ id: 'a.flag', type: 'boolean', default: true });
    const result = await resolveScopedSettingValue({
      handle: takeHandle('a.flag'),
      cwd: '/ws',
      platform: 'linux',
      layers: layersOf({}),
    });
    expect(result.matched).toBe(false);
    expect(result.value).toBe(true);
  });

  it('就近匹配：更长的路径前缀最后覆盖', async () => {
    registerSetting({ id: 'a.mode', type: 'enum', default: 'off', enumValues: ['off', 'broad', 'near'] });
    const result = await resolveScopedSettingValue({
      handle: takeHandle('a.mode'),
      cwd: '/ws/pkg/src',
      platform: 'linux',
      layers: layersOf({
        scopes: [
          { paths: ['/ws/pkg'], values: { 'a.mode': 'near' } },
          { paths: ['/ws'], values: { 'a.mode': 'broad' } },
          { paths: ['/other'], values: { 'a.mode': 'off' } },
        ],
      }),
    });
    expect(result).toMatchObject({ matched: true, value: 'near', provenance: 'path' });
  });

  it('非法值跳过并回退到更低优先级，同一告警只输出一次', async () => {
    registerSetting({ id: 'a.flag', type: 'boolean', default: false });
    const warn = createSettingsWarnSink();
    const input = {
      handle: takeHandle('a.flag'),
      cwd: '/ws',
      platform: 'linux' as const,
      warn,
      layers: layersOf({ user: { 'a.flag': false }, project: { 'a.flag': 'yes' } }),
    };
    const first = await resolveScopedSettingValue(input);
    const second = await resolveScopedSettingValue(input);
    expect(first).toMatchObject({ matched: true, value: false, provenance: 'user' });
    expect(second.value).toBe(false);
    expect(warn.warnings()).toHaveLength(1);
  });

  it('先归一化与校验再取值', async () => {
    registerSetting({
      id: 'a.mode',
      type: 'enum',
      default: 'off',
      enumValues: ['off', 'on'],
      normalize: (value) => (typeof value === 'string' ? value.trim().toLowerCase() : value),
      validate: (value) => {
        if (value === 'bad') {
          throw new Error('bad');
        }
      },
    });
    const warn = createSettingsWarnSink();
    const input = {
      handle: takeHandle('a.mode'),
      cwd: '/ws',
      platform: 'linux' as const,
      warn,
    };
    const normalized = await resolveScopedSettingValue({
      ...input,
      layers: layersOf({ project: { 'a.mode': '  ON  ' } }),
    });
    expect(normalized).toMatchObject({ matched: true, value: 'on', provenance: 'project' });
    const rejected = await resolveScopedSettingValue({
      ...input,
      layers: layersOf({ project: { 'a.mode': ' BAD ' } }),
    });
    expect(rejected.matched).toBe(false);
    expect(warn.warnings()).toHaveLength(1);
  });

  it('字符串命令值在归一化后解析，凭证不执行', async () => {
    registerSetting({
      id: 'a.cmd',
      type: 'string',
      default: 'cb',
      normalize: (value) => (typeof value === 'string' ? value.trim() : value),
    });
    registerSetting({ id: 'a.secret', type: 'string', default: '', credential: true });
    const seen: string[] = [];
    const resolveCommand = async (value: string): Promise<string | undefined> => {
      seen.push(value);
      return 'ok';
    };
    const cmd = await resolveScopedSettingValue({
      handle: takeHandle('a.cmd'),
      cwd: '/ws',
      platform: 'linux',
      resolveCommand,
      layers: layersOf({ project: { 'a.cmd': '  !echo hi  ' } }),
    });
    expect(cmd).toMatchObject({ matched: true, value: 'ok', provenance: 'project' });
    expect(seen).toEqual(['!echo hi']);
    const secret = await resolveScopedSettingValue({
      handle: takeHandle('a.secret'),
      cwd: '/ws',
      platform: 'linux',
      resolveCommand,
      layers: layersOf({ project: { 'a.secret': '!echo hi' } }),
    });
    expect(secret.value).toBe('!echo hi');
    expect(seen).toEqual(['!echo hi']);
  });

  it('命令解析失败回退默认值', async () => {
    registerSetting({ id: 'a.cmd', type: 'string', default: 'cb' });
    const result = await resolveScopedSettingValue({
      handle: takeHandle('a.cmd'),
      cwd: '/ws',
      platform: 'linux',
      resolveCommand: async () => undefined,
      layers: layersOf({ project: { 'a.cmd': '!echo hi' } }),
    });
    expect(result).toMatchObject({ matched: true, value: 'cb', provenance: 'project' });
  });

  it('枚举、数组、记录类型按声明校验', async () => {
    registerSetting({ id: 'b.mode', type: 'enum', default: 'off', enumValues: ['off', 'on'] });
    registerSetting({ id: 'b.list', type: 'array', default: [] });
    registerSetting({ id: 'b.map', type: 'record', default: {} });
    const warn = createSettingsWarnSink();
    const mode = await resolveScopedSettingValue({
      handle: takeHandle('b.mode'),
      cwd: '/ws',
      platform: 'linux',
      warn,
      layers: layersOf({ project: { 'b.mode': 'bad' } }),
    });
    const list = await resolveScopedSettingValue({
      handle: takeHandle('b.list'),
      cwd: '/ws',
      platform: 'linux',
      warn,
      layers: layersOf({ project: { 'b.list': 'not-array' } }),
    });
    const map = await resolveScopedSettingValue({
      handle: takeHandle('b.map'),
      cwd: '/ws',
      platform: 'linux',
      warn,
      layers: layersOf({ project: { 'b.map': [] } }),
    });
    expect(mode.matched).toBe(false);
    expect(list.matched).toBe(false);
    expect(map.matched).toBe(false);
    expect(warn.warnings()).toHaveLength(3);
  });

  it('路径作用域数组在低层数组基础上追加原条目', async () => {
    registerSetting({ id: 'c.list', type: 'array', default: [] });
    const result = await resolveScopedSettingValue({
      handle: takeHandle('c.list'),
      cwd: '/ws/pkg',
      platform: 'linux',
      layers: layersOf({
        user: { 'c.list': ['a'] },
        project: { 'c.list': ['b'] },
        scopes: [{ paths: ['/ws/pkg'], values: { 'c.list': ['c'] } }],
      }),
    });
    expect(result.matched).toBe(true);
    expect(result.value).toEqual(['a', 'b', 'c']);
  });

  it('null 与 undefined 视为未设置，不产生告警', async () => {
    registerSetting({ id: 'd.flag', type: 'boolean', default: true });
    const warn = createSettingsWarnSink();
    const result = await resolveScopedSettingValue({
      handle: takeHandle('d.flag'),
      cwd: '/ws',
      platform: 'linux',
      warn,
      layers: layersOf({ user: { 'd.flag': null }, project: { 'd.flag': undefined } }),
    });
    expect(result.matched).toBe(false);
    expect(warn.warnings()).toHaveLength(0);
  });
});
