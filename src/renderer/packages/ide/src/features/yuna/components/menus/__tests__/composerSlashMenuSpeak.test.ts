import { defaultT } from '../../../../../../../agent-chat/src/i18n';
import {
	mergeSlashMenuEntries,
	resolveSlashMenuRow,
} from '../../../../../../../agent-chat/src/utils/composerSlashCommands';

describe('斜杠菜单内置命令', () => {
	it('包含 /speak 并展示朗读说明', () => {
		const rows = mergeSlashMenuEntries(undefined).map((entry) => resolveSlashMenuRow(entry, defaultT));
		const speak = rows.find((row) => row.name === 'speak');

		expect(speak).toBeDefined();
		expect(speak).toMatchObject({
			label: '/speak',
			insert: { type: 'chip', chip: 'speak' },
		});
		expect(speak?.description).toContain('朗读');
	});

	it('已单独暴露的同名命令不重复出现', () => {
		const names = mergeSlashMenuEntries(undefined).map((entry) => entry.name);
		const compactCount = names.filter((name) => name === 'compact').length;

		expect(compactCount).toBe(1);
		expect(names.filter((name) => name === 'speak')).toHaveLength(1);
	});
});
