/**
 * 活动编辑器投影纯函数测试：覆盖投影规则 1-4 与边界语义。
 */

import { projectActiveEditor } from '../activeEditorProjection';

describe('projectActiveEditor', () => {
  it('规则1：无焦点组时投影为空', () => {
    const result = projectActiveEditor({
      activeGroupId: null,
      activeGroupTabs: new Map([['g1', 'file:///a.ts']]),
      lockedGroupIds: new Set(),
    });
    expect(result).toEqual({ groupId: null, path: null });
  });

  it('规则2：焦点组锁定时回落到组 MRU 栈中下一个非锁定且非空组', () => {
    const result = projectActiveEditor({
      activeGroupId: 'g1',
      activeGroupTabs: new Map([
        ['g1', 'file:///a.ts'],
        ['g2', 'file:///b.ts'],
        ['g3', null],
      ]),
      lockedGroupIds: new Set(['g1', 'g3']),
      groupMru: ['g1', 'g3', 'g2'],
    });
    expect(result).toEqual({ groupId: 'g2', path: 'file:///b.ts' });
  });

  it('规则2：焦点组锁定且回落组为空（无 tab）时按规则 3 语义输出 null path', () => {
    const result = projectActiveEditor({
      activeGroupId: 'g1',
      activeGroupTabs: new Map([
        ['g1', 'file:///a.ts'],
        ['g2', null],
      ]),
      lockedGroupIds: new Set(['g1']),
      groupMru: ['g1', 'g2'],
    });
    expect(result).toEqual({ groupId: 'g2', path: null });
  });

  it('规则2：全部组锁定时投影为空（无可投影活动编辑器）', () => {
    const result = projectActiveEditor({
      activeGroupId: 'g1',
      activeGroupTabs: new Map([['g1', 'file:///a.ts']]),
      lockedGroupIds: new Set(['g1', 'g2']),
      groupMru: ['g1', 'g2'],
    });
    expect(result).toEqual({ groupId: null, path: null });
  });

  it('规则3：焦点组空（无活动 tab）时保留组 id、path 为 null（activeTextEditor === undefined 语义）', () => {
    const result = projectActiveEditor({
      activeGroupId: 'g1',
      activeGroupTabs: new Map([['g1', null]]),
      lockedGroupIds: new Set(),
    });
    expect(result).toEqual({ groupId: 'g1', path: null });
  });

  it('规则3：焦点组不在 tab 表中（悬空组）时按空组语义输出', () => {
    const result = projectActiveEditor({
      activeGroupId: 'gx',
      activeGroupTabs: new Map([['g1', 'file:///a.ts']]),
      lockedGroupIds: new Set(),
    });
    expect(result).toEqual({ groupId: 'gx', path: null });
  });

  it('规则4：焦点组非锁定且有活动 tab 时投影为该组活动文档路径', () => {
    const result = projectActiveEditor({
      activeGroupId: 'g2',
      activeGroupTabs: new Map([
        ['g1', 'file:///a.ts'],
        ['g2', 'file:///d:/work/index.ts'],
      ]),
      lockedGroupIds: new Set(),
    });
    expect(result).toEqual({ groupId: 'g2', path: 'file:///d:/work/index.ts' });
  });

  it('规则2：未提供组 MRU 时按 tab 表出现顺序回落第一个可用组', () => {
    const result = projectActiveEditor({
      activeGroupId: 'g1',
      activeGroupTabs: new Map([
        ['g1', 'file:///a.ts'],
        ['g2', 'file:///b.ts'],
      ]),
      lockedGroupIds: new Set(['g1']),
    });
    expect(result).toEqual({ groupId: 'g2', path: 'file:///b.ts' });
  });

  it('规则2：MRU 栈中仅含已销毁组时跳过悬空项', () => {
    const result = projectActiveEditor({
      activeGroupId: 'g1',
      activeGroupTabs: new Map([['g2', 'file:///b.ts']]),
      lockedGroupIds: new Set(['g1']),
      groupMru: ['g1', 'gDead', 'g2'],
    });
    expect(result).toEqual({ groupId: 'g2', path: 'file:///b.ts' });
  });
});
