/**
 * composerCommandFrecency 单测：权重、记录、同层排序与稳定顺序。
 */
import {
	frecencyWeight,
	normalizeSlashCommandUsage,
	recordSlashCommandUse,
	sortSlashMenuEntriesByFrecency,
	type SlashCommandUsage,
} from '../../../../../../agent-chat/src/utils/composerCommandFrecency';
import type { SlashMenuEntry } from '../../../../../../agent-chat/src/utils/composerSlashCommands';

/** 构造菜单项 */
function entry(name: string): SlashMenuEntry {
	return { id: name, name, insert: { type: 'chip', chip: name }, source: 'builtin' };
}

describe('composerCommandFrecency', () => {
	it('同一命令重复使用累计次数与权重', () => {
		const now = Date.UTC(2026, 0, 8);
		const first = recordSlashCommandUse({}, 'Demo', now);
		const second = recordSlashCommandUse(first, '/demo', now);
		expect(second.demo?.count).toBe(2);
		expect(second.demo?.frecency).toBeCloseTo(frecencyWeight(now) * 2);
	});

	it('归一化丢弃非法条目并小写命令名', () => {
		const usage = normalizeSlashCommandUsage({
			Demo: { count: 2, frecency: 3 },
			bad: { count: 'x' },
			Empty: { count: 0, frecency: 0 },
		});
		expect(usage).toEqual({ demo: { count: 2, frecency: 3 } });
	});

	it('同层按 frecency 降序，不同层前缀优先', () => {
		const usage: SlashCommandUsage = {
			alpha: { count: 1, frecency: 5 },
			beta: { count: 1, frecency: 9 },
		};
		const sorted = sortSlashMenuEntriesByFrecency(
			[entry('alpha'), entry('alphabet'), entry('beta')],
			'al',
			usage
		);
		expect(sorted.map((item) => item.name)).toEqual(['alpha', 'alphabet', 'beta']);
	});

	it('无用量时保持原顺序（稳定排序）', () => {
		const sorted = sortSlashMenuEntriesByFrecency([entry('a'), entry('b'), entry('c')], '', {});
		expect(sorted.map((item) => item.name)).toEqual(['a', 'b', 'c']);
	});
});
