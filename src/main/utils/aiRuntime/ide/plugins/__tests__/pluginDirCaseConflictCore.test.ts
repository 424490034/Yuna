/**
 * @jest-environment node
 */
/**
 * pluginDirCaseConflictCore 单测 — 大小写冲突、无冲突、嵌套路径与等价匹配。
 */
import {
  detectPluginDirCaseConflicts,
  findDirCaseEquivalent,
  findPluginDirCaseMatch,
  formatDirCaseConflictGroup,
  formatPluginDirCaseConflict,
  isCaseInsensitivePlatform,
  normalizePluginDirKey,
  resolveDirCaseCollisions,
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

describe('isCaseInsensitivePlatform 平台判定', () => {
  it('Windows 与 macOS 视为大小写不敏感', () => {
    expect(isCaseInsensitivePlatform('win32')).toBe(true);
    expect(isCaseInsensitivePlatform('darwin')).toBe(true);
  });

  it('Linux 视为大小写敏感', () => {
    expect(isCaseInsensitivePlatform('linux')).toBe(false);
  });
});

describe('resolveDirCaseCollisions 平台感知冲突解析', () => {
  it('Windows 冲突：大小写等价保留首个并记录被跳过项', () => {
    const result = resolveDirCaseCollisions(['Foo', 'foo', 'bar'], { caseSensitive: false });
    expect(result.kept).toEqual(['Foo', 'bar']);
    expect(result.conflicts).toHaveLength(1);
    expect(result.conflicts[0].key).toBe('foo');
    expect(result.conflicts[0].kept).toBe('Foo');
    expect(result.conflicts[0].skipped).toEqual(['foo']);
    expect(result.conflicts[0].duplicates).toEqual([]);
  });

  it('非冲突：不同逻辑名全部保留', () => {
    const result = resolveDirCaseCollisions(['alpha', 'beta', 'gamma'], { caseSensitive: false });
    expect(result.kept).toEqual(['alpha', 'beta', 'gamma']);
    expect(result.conflicts).toEqual([]);
    expect(result.groups).toEqual([]);
  });

  it('真实重复：完全同名折叠为一项且不计为冲突', () => {
    const result = resolveDirCaseCollisions(['Foo', 'Foo'], { caseSensitive: false });
    expect(result.kept).toEqual(['Foo']);
    expect(result.conflicts).toEqual([]);
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0].duplicates).toEqual(['Foo']);
  });

  it('真实重复：仅分隔符差异也不计为冲突', () => {
    const result = resolveDirCaseCollisions(['Group\\Foo', 'Group/Foo'], { caseSensitive: false });
    expect(result.kept).toEqual(['Group\\Foo']);
    expect(result.conflicts).toEqual([]);
    expect(result.groups[0].duplicates).toEqual(['Group/Foo']);
  });

  it('大小写敏感平台：不同大小写保留为独立目录，不产生冲突', () => {
    const result = resolveDirCaseCollisions(['Foo', 'foo'], { caseSensitive: true });
    expect(result.kept).toEqual(['Foo', 'foo']);
    expect(result.conflicts).toEqual([]);
  });

  it('保留首个：后出现的等价项不改变已保留项', () => {
    const result = resolveDirCaseCollisions(['aaa', 'AAA', 'bbb', 'BBB'], { caseSensitive: false });
    expect(result.kept).toEqual(['aaa', 'bbb']);
    expect(result.conflicts.map((group) => group.kept)).toEqual(['aaa', 'bbb']);
  });
});

describe('findDirCaseEquivalent 目标大小写等价匹配', () => {
  it('大小写不敏感平台命中不同大小写的已有目录', () => {
    expect(findDirCaseEquivalent(['Foo', 'bar'], 'foo', { caseSensitive: false })).toBe('Foo');
  });

  it('完全同名不视为大小写冲突', () => {
    expect(findDirCaseEquivalent(['Foo'], 'Foo', { caseSensitive: false })).toBeNull();
  });

  it('大小写敏感平台不产生大小写等价冲突', () => {
    expect(findDirCaseEquivalent(['Foo'], 'foo', { caseSensitive: true })).toBeNull();
  });
});

describe('formatDirCaseConflictGroup 诊断消息', () => {
  it('消息包含保留项与被跳过项', () => {
    const result = resolveDirCaseCollisions(['Foo', 'foo'], { caseSensitive: false });
    const message = formatDirCaseConflictGroup(result.conflicts[0]);
    expect(message).toContain('keep "Foo"');
    expect(message).toContain('skip "foo"');
  });
});
