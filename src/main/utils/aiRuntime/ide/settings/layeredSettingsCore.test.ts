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

  it('set/override 写入前归一化', () => {
    registerSetting({
      id: 'a.count',
      type: 'number',
      default: 1,
      normalize: (value) => (typeof value === 'number' ? Math.max(1, Math.floor(value)) : value),
    });
    const settings = createLayeredSettings();
    const handle = lookupSetting('a.count');
    if (!handle) throw new Error('handle missing');
    settings.set(handle, 3.9, 'global');
    expect(settings.get(handle)).toBe(3);
    settings.override(handle, 0.5);
    expect(settings.get(handle)).toBe(1);
  });

  it('set/override 校验失败抛出且不落层', () => {
    registerSetting({ id: 'a.count', type: 'number', default: 1 });
    const settings = createLayeredSettings();
    const handle = lookupSetting('a.count');
    if (!handle) throw new Error('handle missing');
    expect(() => settings.set(handle, 'bad', 'global')).toThrow(/Invalid value for a\.count/);
    expect(() => settings.override(handle, 'bad')).toThrow(/Invalid value for a\.count/);
    expect(settings.get(handle)).toBe(1);
    expect(settings.provenance(handle)).toBe('default');
  });

  it('resolve 解析 !cmd 命令值', async () => {
    registerSetting({ id: 'a.secret', type: 'string', default: 'fallback' });
    const settings = createLayeredSettings({ resolveCommandValue: async () => 'resolved' });
    const handle = lookupSetting('a.secret');
    if (!handle) throw new Error('handle missing');
    settings.override(handle, '!op read item');
    await expect(settings.resolve(handle)).resolves.toBe('resolved');
    await expect(settings.resolve(handle)).resolves.toBe('resolved');
    expect(settings.get(handle)).toBe('!op read item');
  });

  it('resolve 命令解析失败回退默认值，字面值原样返回', async () => {
    registerSetting({ id: 'a.secret', type: 'string', default: 'fallback' });
    registerSetting({ id: 'a.plain', type: 'string', default: 'plain' });
    const settings = createLayeredSettings({ resolveCommandValue: async () => undefined });
    const secret = lookupSetting('a.secret');
    const plain = lookupSetting('a.plain');
    if (!secret || !plain) throw new Error('handle missing');
    settings.override(secret, '!op read item');
    settings.override(plain, 'literal');
    await expect(settings.resolve(secret)).resolves.toBe('fallback');
    await expect(settings.resolve(plain)).resolves.toBe('literal');
  });

  it('resolve 对凭证不执行命令值，直接返回默认值', async () => {
    registerSetting({ id: 'a.apiKey', type: 'string', default: 'fallback', credential: true });
    const resolveCommandValue = jest.fn(async () => 'resolved');
    const settings = createLayeredSettings({ resolveCommandValue });
    const handle = lookupSetting('a.apiKey');
    if (!handle) throw new Error('handle missing');
    settings.override(handle, '!op read item');
    await expect(settings.resolve(handle)).resolves.toBe('fallback');
    expect(resolveCommandValue).not.toHaveBeenCalled();
  });

  it('resolve 对凭证字面值同样返回默认值', async () => {
    registerSetting({ id: 'a.apiKey', type: 'string', default: 'fallback', credential: true });
    const settings = createLayeredSettings();
    const handle = lookupSetting('a.apiKey');
    if (!handle) throw new Error('handle missing');
    settings.override(handle, 'literal-secret');
    await expect(settings.resolve(handle)).resolves.toBe('fallback');
  });

  it('设置项 env 声明直接生效且 provenance=env', () => {
    registerSetting({ id: 'a.flag', type: 'boolean', default: false, env: 'YUAN_TEST_FLAG' });
    const settings = createLayeredSettings();
    const handle = lookupSetting('a.flag');
    if (!handle) throw new Error('handle missing');
    const previous = process.env.YUAN_TEST_FLAG;
    process.env.YUAN_TEST_FLAG = 'true';
    try {
      expect(settings.get(handle)).toBe(true);
      expect(settings.provenance(handle)).toBe('env');
    } finally {
      if (previous === undefined) {
        delete process.env.YUAN_TEST_FLAG;
      } else {
        process.env.YUAN_TEST_FLAG = previous;
      }
    }
  });

  it('env fallback 声明让位于已配置的持久层', () => {
    registerSetting({
      id: 'a.mode',
      type: 'string',
      default: 'default',
      env: { name: 'YUAN_TEST_MODE', fallback: true },
    });
    const settings = createLayeredSettings();
    const handle = lookupSetting('a.mode');
    if (!handle) throw new Error('handle missing');
    const previous = process.env.YUAN_TEST_MODE;
    process.env.YUAN_TEST_MODE = 'from-env';
    try {
      expect(settings.get(handle)).toBe('from-env');
      settings.set(handle, 'configured', 'global');
      expect(settings.get(handle)).toBe('configured');
      expect(settings.provenance(handle)).toBe('global');
    } finally {
      if (previous === undefined) {
        delete process.env.YUAN_TEST_MODE;
      } else {
        process.env.YUAN_TEST_MODE = previous;
      }
    }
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
