/**
 * 能力源快照聚合测试：按来源分组、禁用来源过滤与错误透传。
 */
import { buildCapabilitySourceSnapshot } from '../capabilitySourcesService';
import type { CapabilitySourceEntry } from '../../../../../../shared/ide/capabilitySources';

/** 替身条目集合 */
const ENTRIES: CapabilitySourceEntry[] = [
	{ kind: 'rule', name: 'AGENTS.md', source: 'workspace' },
	{ kind: 'skill', name: 'reviewer', source: 'workspace' },
	{ kind: 'command', name: 'ship', source: 'plugin' },
	{ kind: 'mcp', name: 'github', source: 'legacy' },
];

describe('buildCapabilitySourceSnapshot', () => {
	it('按来源分组并携带扫描错误', () => {
		const snapshot = buildCapabilitySourceSnapshot(ENTRIES, {}, ['scan-warn']);
		expect(snapshot.errors).toEqual(['scan-warn']);
		expect(snapshot.groups).toHaveLength(4);
		expect(
			snapshot.groups.find((group) => group.source === 'workspace')?.counts,
		).toEqual({ rule: 1, skill: 1 });
	});

	it('禁用来源后该来源分组为空', () => {
		const snapshot = buildCapabilitySourceSnapshot(ENTRIES, {
			plugin: false,
			legacy: false,
		});
		expect(snapshot.groups.find((group) => group.source === 'plugin')).toEqual({
			source: 'plugin',
			enabled: false,
			entries: [],
			counts: {},
		});
		expect(snapshot.groups.find((group) => group.source === 'legacy')?.entries).toEqual([]);
		expect(snapshot.groups.find((group) => group.source === 'workspace')?.entries).toHaveLength(2);
	});
});
