import { findTeamRolesMissingModels } from '../../../../../agent-chat/src/utils/teamModelValidation';

describe('findTeamRolesMissingModels', () => {
	it('内置团队角色允许继承当前会话所选模型', () => {
		expect(
			findTeamRolesMissingModels(
				{
					source: 'builtin',
					experts: [],
				},
				[{ id: 'gpt-5', providerId: 'provider-1', displayName: 'GPT-5', requestName: 'gpt-5' }]
			)
		).toEqual([]);
	});

	it('标记非法的内置团队全局模型 id', () => {
		expect(
			findTeamRolesMissingModels(
				{
					source: 'builtin',
					experts: [],
					builtinGlobalModelId: 'missing-model',
				},
				[{ id: 'gpt-5', providerId: 'provider-1', displayName: 'GPT-5', requestName: 'gpt-5' }]
			)
		).toEqual([
			{
				kind: 'builtin_global',
				key: 'builtin-global-model',
			},
		]);
	});

	it('标记非法的内置角色级模型覆盖', () => {
		expect(
			findTeamRolesMissingModels(
				{
					source: 'builtin',
					experts: [],
					builtinExpertModelOverrides: {
						'builtin-engineering_frontend_developer': 'missing-model',
					},
				},
				[{ id: 'gpt-5', providerId: 'provider-1', displayName: 'GPT-5', requestName: 'gpt-5' }]
			)
		).toEqual([
			{
				kind: 'builtin_role',
				key: 'builtin-role:builtin-engineering_frontend_developer',
				expertId: 'builtin-engineering_frontend_developer',
			},
		]);
	});

	it('仅标记显式配置的非法首选模型 id', () => {
		expect(
			findTeamRolesMissingModels(
				{
					source: 'custom',
					experts: [
						{
							id: 'lead',
							name: 'Team Lead',
							roleType: 'team_lead',
							assignmentKey: 'team_lead',
							systemPrompt: 'lead',
							enabled: true,
						},
						{
							id: 'bad-model',
							name: 'Reviewer',
							roleType: 'reviewer',
							assignmentKey: 'reviewer',
							systemPrompt: 'review',
							preferredModelId: 'missing-model',
							enabled: true,
						},
					],
				},
				[{ id: 'gpt-5', providerId: 'provider-1', displayName: 'GPT-5', requestName: 'gpt-5' }]
			)
		).toEqual([
			{
				kind: 'role',
				key: 'role:bad-model',
				role: {
					id: 'bad-model',
					name: 'Reviewer',
					roleType: 'reviewer',
					assignmentKey: 'reviewer',
					systemPrompt: 'review',
					preferredModelId: 'missing-model',
					enabled: true,
				},
			},
		]);
	});
});
