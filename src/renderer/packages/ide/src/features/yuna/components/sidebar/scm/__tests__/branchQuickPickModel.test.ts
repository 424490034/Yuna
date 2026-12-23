/**
 * 分支快速选择分组模型测试：本地/远程标题、过滤与键盘可选索引。
 */

import { buildScmBranchPickModel } from '../../../../../../../../agent-chat/src/components/sidebar/scm/branchQuickPickModel';

/** 构造模型输入 */
function build(local: string[], remote: string[], query = '') {
	return buildScmBranchPickModel({
		local,
		remote,
		query,
		localTitleKey: 'scm.branchQuickPick.localGroup',
		remoteTitleKey: 'scm.branchQuickPick.remoteGroup',
	});
}

describe('buildScmBranchPickModel', () => {
	it('本地与远程都有内容时输出分组标题，选项保持本地在前', () => {
		const model = build(['main', 'dev'], ['origin/main', 'origin/feature']);

		expect(model.rows.map((row) => (row.kind === 'header' ? `#${row.labelKey}` : row.name))).toEqual([
			'#scm.branchQuickPick.localGroup',
			'main',
			'dev',
			'#scm.branchQuickPick.remoteGroup',
			'origin/main',
			'origin/feature',
		]);
		expect(model.options).toEqual([
			{ name: 'main', remote: false },
			{ name: 'dev', remote: false },
			{ name: 'origin/main', remote: true },
			{ name: 'origin/feature', remote: true },
		]);
	});

	it('只有本地分支时保持扁平列表（不出现多余分组标题）', () => {
		const model = build(['main', 'dev'], []);

		expect(model.rows.every((row) => row.kind === 'branch')).toBe(true);
		expect(model.options.map((option) => option.name)).toEqual(['main', 'dev']);
	});

	it('过滤后仅命中远程分支时仍保留远程标题', () => {
		const model = build(['main'], ['origin/feature'], 'feature');

		expect(model.rows.map((row) => (row.kind === 'header' ? `#${row.labelKey}` : row.name))).toEqual([
			'#scm.branchQuickPick.remoteGroup',
			'origin/feature',
		]);
		expect(model.options).toEqual([{ name: 'origin/feature', remote: true }]);
	});

	it('分支行索引与可选分支顺序一致', () => {
		const model = build(['main'], ['origin/main']);
		const branchRows = model.rows.filter((row) => row.kind === 'branch');

		expect(branchRows.map((row) => (row.kind === 'branch' ? row.index : -1))).toEqual([0, 1]);
	});

	it('无匹配时返回空行与空选项', () => {
		const model = build(['main'], ['origin/main'], 'missing');

		expect(model.rows).toEqual([]);
		expect(model.options).toEqual([]);
	});
});
