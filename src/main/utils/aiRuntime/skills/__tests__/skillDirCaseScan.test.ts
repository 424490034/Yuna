/**
 * @jest-environment node
 */
/**
 * skillDirCaseScan 单测 — 技能目录扫描的 Windows 冲突、非冲突、真实重复、
 * 大小写敏感平台与诊断输出。
 */
import { planSkillDirCaseScan, summarizeSkillDirCaseConflicts } from '../skillDirCaseScan';

describe('planSkillDirCaseScan Windows 行为', () => {
  it('大小写等价目录视为冲突：保留首个并跳过其余', () => {
    const result = planSkillDirCaseScan(['Foo', 'foo', 'bar'], 'win32');
    expect(result.kept).toEqual(['Foo', 'bar']);
    expect(result.conflicts).toHaveLength(1);
    expect(result.conflicts[0].kept).toBe('Foo');
    expect(result.conflicts[0].skipped).toEqual(['foo']);
  });

  it('不同目录名不构成冲突', () => {
    const result = planSkillDirCaseScan(['alpha', 'beta'], 'win32');
    expect(result.kept).toEqual(['alpha', 'beta']);
    expect(result.conflicts).toEqual([]);
  });

  it('真实重复折叠为一项且不计为冲突', () => {
    const result = planSkillDirCaseScan(['Foo', 'Foo'], 'win32');
    expect(result.kept).toEqual(['Foo']);
    expect(result.conflicts).toEqual([]);
    expect(result.groups[0].duplicates).toEqual(['Foo']);
  });
});

describe('planSkillDirCaseScan 大小写敏感平台', () => {
  it('Linux 上不同大小写是不同目录，全部保留', () => {
    const result = planSkillDirCaseScan(['Foo', 'foo'], 'linux');
    expect(result.kept).toEqual(['Foo', 'foo']);
    expect(result.conflicts).toEqual([]);
  });
});

describe('summarizeSkillDirCaseConflicts 诊断', () => {
  it('每条冲突生成包含双方的可读诊断', () => {
    const result = planSkillDirCaseScan(['Foo', 'foo'], 'win32');
    const lines = summarizeSkillDirCaseConflicts(result);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('Foo');
    expect(lines[0]).toContain('foo');
  });

  it('无冲突时返回空数组', () => {
    const result = planSkillDirCaseScan(['alpha', 'beta'], 'win32');
    expect(summarizeSkillDirCaseConflicts(result)).toEqual([]);
  });
});
