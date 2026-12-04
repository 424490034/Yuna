/**
 * @jest-environment node
 */
/**
 * pluginDirCaseConflictCore 单测 — 大小写冲突、无冲突、嵌套路径与等价匹配。
 */
import {
  detectPluginDirCaseConflicts,
  findPluginDirCaseMatch,
  formatPluginDirCaseConflict,
  normalizePluginDirKey,
} from '../pluginDirCaseConflictCore';

describe('normalizePluginDirKey 归一化', () => {
  it('统一分隔符并逐段转小写', () => {
    expect(normalizePluginDirKey('Group\\Sub\\Foo')).toBe('group/sub/foo');
    expect(normalizePluginDirKey('  GROUP/Sub/foo  ')).toBe('group/sub/foo');
    expect(normalizePluginDirKey('')).toBe('');
  });
});

describe('detectPluginDirCaseConflicts 冲突检测', () => {
  it('同名不同大小写判定为冲突并返回双方', () => {
    const conflicts = detectPluginDirCaseConflicts(['Foo', 'foo', 'bar']);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].key).toBe('foo');
    expect(conflicts[0].names).toEqual(['Foo', 'foo']);
    expect(conflicts[0].suggestionKey).toBe('settings.plugins.caseConflict.suggestion');
  });

  it('无大小写冲突返回空列表', () => {
    expect(detectPluginDirCaseConflicts(['alpha', 'beta', 'gamma'])).toEqual([]);
  });

  it('完全相同的重复项不算冲突', () => {
    expect(detectPluginDirCaseConflicts(['Foo', 'Foo'])).toEqual([]);
  });

  it('嵌套路径按完整相对路径比较', () => {
    expect(detectPluginDirCaseConflicts(['Group/Foo', 'group/foo'])).toHaveLength(1);
    expect(detectPluginDirCaseConflicts(['Group/Foo', 'Other/foo'])).toEqual([]);
    // info Windows 反斜杠路径与正斜杠路径等价
    expect(detectPluginDirCaseConflicts(['Group\\Foo', 'group/foo'])).toHaveLength(1);
  });
});

describe('findPluginDirCaseMatch 等价目录匹配', () => {
  it('命中大小写等价目录时返回已有原始名称', () => {
    expect(findPluginDirCaseMatch(['Alpha', 'Beta'], 'alpha')).toBe('Alpha');
    expect(findPluginDirCaseMatch(['Alpha', 'Beta'], 'ALPHA')).toBe('Alpha');
  });

  it('无等价目录返回 null', () => {
    expect(findPluginDirCaseMatch(['Alpha', 'Beta'], 'gamma')).toBeNull();
    expect(findPluginDirCaseMatch([], 'alpha')).toBeNull();
  });
});

describe('formatPluginDirCaseConflict 消息', () => {
  it('消息包含冲突双方与处置建议', () => {
    const message = formatPluginDirCaseConflict({
      key: 'foo',
      names: ['Foo', 'foo'],
      suggestionKey: 'settings.plugins.caseConflict.suggestion',
    });
    expect(message).toContain('Foo');
    expect(message).toContain('foo');
    expect(message).toContain('Rename or remove');
  });
});
