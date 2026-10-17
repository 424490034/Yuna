import { prepareAgentUserTurn, type AgentPrepSkill } from './agentMessagePrepCore';
import { syncProcessSkills } from './ideXdevRuntimeCore';
import { getProcessSkills } from './ideSkillUrlCore';

/** 构造装配技能清单 */
function makeSkills(): AgentPrepSkill[] {
	return [
		{
			slug: 'alpha',
			content: '# alpha 正文\n执行步骤…',
			name: 'alpha',
			description: 'alpha 技能',
			skillDir: 'D:/repo/.yuna/skills/alpha',
		},
	];
}

describe('技能链路 skill:// 对齐', () => {
	it('./slug 触发：system 块为读取指引而非正文全文', () => {
		const result = prepareAgentUserTurn({
			userText: './alpha 帮我做 x',
			commands: [],
			skills: makeSkills(),
			rules: [],
		});
		// info 前缀剥离
		expect(result.userText).toBe('帮我做 x');
		expect(result.skillSystemBlock).toContain('#### Skill: alpha');
		// info 指引含 skill:// 读取说明，不含正文全文
		expect(result.skillSystemBlock).toContain('read skill://alpha');
		expect(result.skillSystemBlock).not.toContain('执行步骤…');
	});

	it('./slug 空参：占位文案引导读取', () => {
		const result = prepareAgentUserTurn({
			userText: './alpha',
			commands: [],
			skills: makeSkills(),
			rules: [],
		});
		expect(result.userText).toContain('读取技能正文');
	});

	it('syncProcessSkills：装配清单编译为 skill:// 元数据并注入', () => {
		const metas = syncProcessSkills(makeSkills());
		expect(metas).toHaveLength(1);
		expect(metas[0]?.name).toBe('alpha');
		expect(metas[0]?.filePath).toBe('D:/repo/.yuna/skills/alpha/SKILL.md');
		expect(metas[0]?.baseDir).toBe('D:/repo/.yuna/skills/alpha');
		// info 进程级注册可读（skill handler 上下文缺省兜底源）
		expect(getProcessSkills()[0]?.name).toBe('alpha');
	});

	it('syncProcessSkills：无 skillDir 的条目跳过', () => {
		const metas = syncProcessSkills([{ slug: 'orphan', content: 'x' }]);
		expect(metas).toHaveLength(0);
	});
});