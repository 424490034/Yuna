import { getTeamPresetDefaults, getTeamSourceDefaults, inferTeamSource } from '../../../../../agent-chat/src/utils/teamPresetCatalog';

describe('getTeamPresetDefaults', () => {
	it('engineering 模板默认关闭评审预检', () => {
		expect(getTeamPresetDefaults('engineering')).toMatchObject({
			requirePlanApproval: true,
			enablePreflightReview: false,
		});
	});
});

describe('team source helpers', () => {
	it('新建团队设置默认落内置来源', () => {
		expect(inferTeamSource(undefined)).toBe('builtin');
		expect(getTeamSourceDefaults('builtin')).toMatchObject({
			requirePlanApproval: true,
			enablePreflightReview: false,
		});
	});

	it('旧版 preset 配置保留在自定义来源', () => {
		expect(
			inferTeamSource({
				useDefaults: true,
				presetId: 'engineering',
				experts: [],
			})
		).toBe('custom');
	});
});
