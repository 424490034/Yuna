import { buildTeamAvatarSeed } from '../../../../../agent-chat/src/utils/teamAvatarSeed';

describe('buildTeamAvatarSeed', () => {
	it('优先使用 assignmentKey，保证同一角色跨卡片头像稳定', () => {
		expect(
			buildTeamAvatarSeed({
				roleType: 'custom',
				assignmentKey: 'game_designer',
				avatarSeed: 'proposal-1:0:game_designer',
			})
		).toBe('custom:game_designer');
		expect(
			buildTeamAvatarSeed({
				roleType: 'custom',
				assignmentKey: 'game_designer',
				avatarSeed: 'task-42',
			})
		).toBe('custom:game_designer');
	});

	it('无稳定 assignmentKey 时回退 avatarSeed', () => {
		expect(
			buildTeamAvatarSeed({
				roleType: 'custom',
				avatarSeed: 'task-42',
			})
		).toBe('task-42');
	});
});
