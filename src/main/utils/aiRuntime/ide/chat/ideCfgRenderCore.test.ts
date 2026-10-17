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
});
