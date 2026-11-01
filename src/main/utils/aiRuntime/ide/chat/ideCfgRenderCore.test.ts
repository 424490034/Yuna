// info cfg 读渲染：命名空间解析 + 树/单条渲染 + 脱敏
import { registerSetting, clearSettingsForTests, lookupSetting } from '../settings/settingsRegistryCore';
import { createLayeredSettings } from '../settings/layeredSettingsCore';
import { resolveCfgSegments, renderCfgLeaf, renderCfgTree } from './ideCfgRenderCore';

// info 每个用例前清空注册表
beforeEach(() => {
  clearSettingsForTests();
});

describe('ideCfgRenderCore', () => {
  it('空段返回全部设置', () => {
    registerSetting({ id: 'a.x', type: 'boolean', default: false });
    registerSetting({ id: 'b.y', type: 'boolean', default: false });
    expect(resolveCfgSegments([]).members.map((m) => m.id)).toEqual(['a.x', 'b.y']);
  });

  it('完整 id 命中叶子', () => {
    registerSetting({ id: 'agent.xdevTools', type: 'boolean', default: true });
    const resolved = resolveCfgSegments(['agent', 'xdevTools']);
    expect(resolved.leaf?.id).toBe('agent.xdevTools');
    expect(resolved.members).toEqual([]);
  });

  it('命名空间命中成员且回显规范大小写', () => {
    registerSetting({ id: 'agent.xdevTools', type: 'boolean', default: true });
    registerSetting({ id: 'agent.xdevDocs', type: 'enum', default: 'catalog', enumValues: ['catalog'] });
    const resolved = resolveCfgSegments(['AGENT']);
    expect(resolved.path).toBe('agent');
    expect(resolved.members.map((m) => m.id)).toEqual(['agent.xdevTools', 'agent.xdevDocs']);
  });

  it('未知路径抛错含建议', () => {
    registerSetting({ id: 'agent.xdevTools', type: 'boolean', default: true });
    expect(() => resolveCfgSegments(['agent', 'xdevToo'])).toThrow(/Unknown setting/);
  });

  it('单条渲染含 value/type/default/source', () => {
    registerSetting({ id: 'a.flag', type: 'boolean', default: false });
    const settings = createLayeredSettings();
    const handle = lookupSetting('a.flag');
    if (!handle) throw new Error('missing');
    settings.override(handle, true);
    const text = renderCfgLeaf(settings, handle);
    expect(text).toContain('a.flag: true');
    expect(text).toContain('type: boolean');
    expect(text).toContain('default: false');
    expect(text).toContain('source: session override');
  });

  it('enum 渲染含 values', () => {
    registerSetting({ id: 'a.mode', type: 'enum', default: 'off', enumValues: ['off', 'on'] });
    const settings = createLayeredSettings();
    const handle = lookupSetting('a.mode');
    if (!handle) throw new Error('missing');
    expect(renderCfgLeaf(settings, handle)).toContain('values: [off, on]');
  });

  it('credential 脱敏', () => {
    registerSetting({ id: 'key.api', type: 'string', default: '', credential: true });
    const settings = createLayeredSettings();
    const handle = lookupSetting('key.api');
    if (!handle) throw new Error('missing');
    settings.override(handle, 'secret');
    expect(renderCfgLeaf(settings, handle)).toContain('<redacted>');
  });

  it('树渲染注释含 enum 值与描述首句', () => {
    registerSetting({ id: 'a.mode', type: 'enum', default: 'off', enumValues: ['off', 'on'], description: '模式说明。后续句子。' });
    const settings = createLayeredSettings();
    const handle = lookupSetting('a.mode');
    if (!handle) throw new Error('missing');
    const { text } = renderCfgTree(settings, [handle], '');
    expect(text).toContain('off|on');
    expect(text).toContain('模式说明。');
  });

  it('树渲染输出中间命名空间头行', () => {
    registerSetting({ id: 'agent.a.b', type: 'boolean', default: false });
    registerSetting({ id: 'agent.c', type: 'boolean', default: false });
    registerSetting({ id: 'agent.d.e.f', type: 'string', default: 'x' });
    const settings = createLayeredSettings();
    const resolved = resolveCfgSegments(['agent']);
    const { text } = renderCfgTree(settings, resolved.members, resolved.path);
    expect(text).toBe(['a:', '  b: false', 'c: false', 'd:', '  e:', '    f: x'].join('\n'));
  });

  it('modified 深比较键序不敏感（record 键序不同不算修改）', () => {
    registerSetting({ id: 'a.rec', type: 'record', default: { b: 2, a: 1 } });
    const settings = createLayeredSettings();
    const handle = lookupSetting('a.rec');
    if (!handle) throw new Error('missing');
    settings.override(handle, { a: 1, b: 2 });
    const { text, modified } = renderCfgTree(settings, [handle], '');
    expect(modified).toBe(0);
    expect(text).not.toContain('default ');
  });

  it('modified 统计非默认条目', () => {
    registerSetting({ id: 'a.flag', type: 'boolean', default: false });
    registerSetting({ id: 'b.flag', type: 'boolean', default: false });
    const settings = createLayeredSettings();
    const handle = lookupSetting('a.flag');
    if (!handle) throw new Error('missing');
    settings.override(handle, true);
    const handles = [lookupSetting('a.flag'), lookupSetting('b.flag')].filter(
      (candidate): candidate is NonNullable<typeof candidate> => candidate !== undefined,
    );
    const { text, modified } = renderCfgTree(settings, handles, '');
    expect(modified).toBe(1);
    expect(text).toContain('flag: true  # default false');
    expect(text).toContain('flag: false');
  });
});
