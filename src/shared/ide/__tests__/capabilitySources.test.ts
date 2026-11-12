/**
 * 能力源分组与整源启停测试：分组计数、禁用来源过滤与覆盖归一化。
 */
import {
  applyCapabilitySourceState,
  filterEnabledCapabilityEntries,
  groupCapabilitySourceEntries,
  isCapabilitySourceEnabled,
  normalizeCapabilitySourceOverrides,
  type CapabilitySourceEntry,
} from '../capabilitySources';

/** 测试条目集合 */
const ENTRIES: CapabilitySourceEntry[] = [
  { kind: 'rule', name: 'AGENTS.md', source: 'workspace' },
  { kind: 'skill', name: 'reviewer', source: 'workspace' },
  { kind: 'skill', name: 'formatter', source: 'user' },
  { kind: 'hook', name: 'session-end', source: 'workspace' },
  { kind: 'mcp', name: 'github', source: 'plugin' },
  { kind: 'command', name: 'ship', source: 'legacy' },
];

describe('capabilitySources', () => {
  it('按来源分组并统计类型数量', () => {
    const groups = groupCapabilitySourceEntries(ENTRIES, {});
    expect(groups.map((group) => group.source)).toEqual([
      'user',
      'workspace',
      'plugin',
      'legacy',
    ]);
    const workspace = groups.find((group) => group.source === 'workspace');
    expect(workspace?.entries).toHaveLength(3);
    expect(workspace?.counts).toEqual({ rule: 1, skill: 1, hook: 1 });
    expect(groups.find((group) => group.source === 'plugin')?.counts).toEqual({ mcp: 1 });
  });

  it('禁用来源后其条目从分组与过滤结果中消失', () => {
    const overrides = { workspace: false };
    const groups = groupCapabilitySourceEntries(ENTRIES, overrides);
    const workspace = groups.find((group) => group.source === 'workspace');
    expect(workspace?.enabled).toBe(false);
    expect(workspace?.entries).toHaveLength(0);
    expect(filterEnabledCapabilityEntries(ENTRIES, overrides)).toEqual([
      ENTRIES[2],
      ENTRIES[4],
      ENTRIES[5],
    ]);
    expect(applyCapabilitySourceState(ENTRIES, overrides)).toHaveLength(3);
  });

  it('仅识别合法来源与布尔覆盖值', () => {
    expect(
      normalizeCapabilitySourceOverrides({
        user: false,
        workspace: 'no',
        unknown: false,
      }),
    ).toEqual({ user: false });
    expect(isCapabilitySourceEnabled({ user: false }, 'user')).toBe(false);
    expect(isCapabilitySourceEnabled({ user: false }, 'workspace')).toBe(true);
    expect(isCapabilitySourceEnabled(undefined, 'legacy')).toBe(true);
  });
});
