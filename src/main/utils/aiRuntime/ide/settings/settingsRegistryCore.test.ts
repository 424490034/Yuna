// info 设置注册表核心：注册 / 查询 / 类型化解析 / 稳定声明顺序 / credential 脱敏
import {
  registerSetting,
  allSettings,
  lookupSetting,
  clearSettingsForTests,
  formatSettingValue,
  settingsByTab,
} from './settingsRegistryCore';

// info 每个用例前清空注册表，避免跨用例污染
beforeEach(() => {
  clearSettingsForTests();
});

describe('settingsRegistryCore', () => {
  it('按声明顺序返回全部设置项', () => {
    registerSetting({ id: 'a.first', type: 'boolean', default: false });
    registerSetting({ id: 'a.second', type: 'string', default: 'x' });
    expect(allSettings().map((s) => s.id)).toEqual(['a.first', 'a.second']);
  });

  it('lookupSetting 按 id 命中，未知返回 undefined', () => {
    registerSetting({ id: 'agent.xdevTools', type: 'boolean', default: true });
    expect(lookupSetting('agent.xdevTools')?.id).toBe('agent.xdevTools');
    expect(lookupSetting('agent.missing')).toBeUndefined();
  });

  it.each(['constructor', '__proto__', 'prototype', 'toString'])(
    '原型键 %s 不作为设置 id 命中',
    (protoKey) => {
      registerSetting({ id: 'agent.xdevTools', type: 'boolean', default: true });
      expect(lookupSetting(protoKey)).toBeUndefined();
    },
  );

  it('重复 id 注册抛错', () => {
    registerSetting({ id: 'dup', type: 'boolean', default: false });
    expect(() => registerSetting({ id: 'dup', type: 'boolean', default: true })).toThrow();
  });

  it('segments 为点分 id 拆分', () => {
    registerSetting({ id: 'agent.xdevDocs', type: 'enum', default: 'catalog', enumValues: ['catalog', 'inline'] });
    expect(lookupSetting('agent.xdevDocs')?.segments).toEqual(['agent', 'xdevDocs']);
  });

  it('parse 按类型解析文本', () => {
    registerSetting({ id: 'b.flag', type: 'boolean', default: false });
    registerSetting({ id: 'b.count', type: 'number', default: 0 });
    registerSetting({ id: 'b.mode', type: 'enum', default: 'off', enumValues: ['off', 'on'] });
    registerSetting({ id: 'b.list', type: 'array', default: [] });
    registerSetting({ id: 'b.map', type: 'record', default: {} });
    expect(lookupSetting('b.flag')?.parse('true')).toBe(true);
    expect(lookupSetting('b.flag')?.parse('0')).toBe(false);
    expect(lookupSetting('b.count')?.parse('3')).toBe(3);
    expect(lookupSetting('b.mode')?.parse('on')).toBe('on');
    expect(lookupSetting('b.list')?.parse('["a"]')).toEqual(['a']);
    expect(lookupSetting('b.map')?.parse('{"k":1}')).toEqual({ k: 1 });
  });

  it('default 返回克隆（数组/记录可安全改写）', () => {
    registerSetting({ id: 'c.list', type: 'array', default: ['x'] });
    const first = lookupSetting('c.list')?.default as string[];
    first.push('y');
    expect(lookupSetting('c.list')?.default).toEqual(['x']);
  });

  it('parse 应用 normalize 并执行 validate', () => {
    const validated: unknown[] = [];
    registerSetting({
      id: 'd.count',
      type: 'number',
      default: 1,
      normalize: (value) => (typeof value === 'number' ? Math.max(1, Math.floor(value)) : value),
      validate: (value) => {
        validated.push(value);
        if (typeof value !== 'number' || value < 1) throw new Error('must be positive');
      },
    });
    expect(lookupSetting('d.count')?.parse('3.9')).toBe(3);
    expect(validated).toEqual([3]);
  });

  it('parse 拒绝类型不匹配与非法枚举', () => {
    registerSetting({ id: 'd.list', type: 'array', default: [] });
    registerSetting({ id: 'd.mode', type: 'enum', default: 'a', enumValues: ['a', 'b'] });
    expect(() => lookupSetting('d.list')?.parse('"x"')).toThrow(/Invalid value for d\.list/);
    expect(() => lookupSetting('d.mode')?.parse('c')).toThrow(/Invalid value for d\.mode/);
  });

  it('credential 标记与脱敏格式', () => {
    registerSetting({ id: 'key.api', type: 'string', default: '', credential: true });
    registerSetting({ id: 'plain.value', type: 'string', default: 'x' });
    const credential = lookupSetting('key.api');
    const plain = lookupSetting('plain.value');
    if (!credential || !plain) throw new Error('missing');
    expect(credential.isCredential).toBe(true);
    expect(plain.isCredential).toBe(false);
    expect(formatSettingValue(credential, 'secret')).toBe('<redacted>');
    expect(formatSettingValue(credential, '')).toBe('');
    expect(formatSettingValue(plain, 'visible')).toBe('visible');
  });

  it('保留 UI 元数据与合并语义，并按标签页筛选', () => {
    const handle = registerSetting({
      id: 'a.ui',
      type: 'array',
      default: [],
      merge: 'replace',
      ui: {
        tab: 'prompt',
        group: 'Context',
        labelKey: 'k',
        descriptionKey: 'd',
      },
    });
    registerSetting({ id: 'a.plain', type: 'boolean', default: false });
    expect(handle.merge).toBe('replace');
    expect(handle.ui?.tab).toBe('prompt');
    expect(settingsByTab('prompt').map((item) => item.id)).toEqual(['a.ui']);
  });

  it('未声明合并语义时默认 append', () => {
    const handle = registerSetting({ id: 'a.arr', type: 'array', default: [] });
    expect(handle.merge).toBe('append');
  });
});
