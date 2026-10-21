import { SCM_COMMIT_ONCE_ACTIONS, selectCommitOnceActions } from '../scmCommitMenu';

describe('提交动作下拉的一次性动作集合', () => {
	it('提供修补上次提交 / 签名 / 提交全部 / 跳过校验提交四个动作', () => {
		expect(SCM_COMMIT_ONCE_ACTIONS.map((action) => action.key)).toEqual([
			'commitAmend',
			'commitSignoff',
			'commitAll',
			'commitNoVerify',
		]);
	});

	it('每个动作携带对应的提交选项', () => {
		const byKey = new Map(SCM_COMMIT_ONCE_ACTIONS.map((action) => [action.key, action.options]));
		expect(byKey.get('commitAmend')).toEqual({ amend: true });
		expect(byKey.get('commitSignoff')).toEqual({ signoff: true });
		expect(byKey.get('commitAll')).toEqual({ all: true });
		expect(byKey.get('commitNoVerify')).toEqual({ noVerify: true });
	});

	it('每个动作都有文案键（i18n key）', () => {
		for (const action of SCM_COMMIT_ONCE_ACTIONS) {
			expect(action.labelKey).toMatch(/^scm\./);
		}
	});
});

describe('selectCommitOnceActions', () => {
	it('存在可修补的 HEAD 时提供全部一次性动作', () => {
		expect(selectCommitOnceActions(true).map((action) => action.key)).toEqual([
			'commitAmend',
			'commitSignoff',
			'commitAll',
			'commitNoVerify',
		]);
	});

	it('没有可修补的 HEAD 时隐藏修补上次提交，其余动作保留', () => {
		expect(selectCommitOnceActions(false).map((action) => action.key)).toEqual([
			'commitSignoff',
			'commitAll',
			'commitNoVerify',
		]);
	});
});
