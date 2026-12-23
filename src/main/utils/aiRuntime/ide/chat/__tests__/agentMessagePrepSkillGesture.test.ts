/**
 * 裸 /name 技能手势触发测试（公开技能名语法）：
 * - /skill: 与 ./slug 均未命中时，任意 token 边界的 /技能名 命中清单技能即注入全文
 * - SKILL.md 正文经 user-invocation 模板进 skillPromptMessage，不依赖模型主动 read skill://
 * - 文件路径（/usr/bin）与分数（5/8）不误报；slash 命令与手势互斥（slash 命中在手势之前不进入手势）
 */
import { matchSkillGesture, prepareAgentUserTurn, type AgentPrepCommand, type AgentPrepSkill } from '../agentMessagePrepCore';

/** 构造清单技能 */
function makeSkill(slug: string, overrides: Partial<AgentPrepSkill> = {}): AgentPrepSkill {
	return {
		slug,
		content: `# ${slug} workflow\n1. read the target file.\n2. apply the fix.`,
		name: slug,
		description: `${slug} description`,
		skillDir: `/ws/.yuna/skills/${slug}`,
		...overrides,
	};
}

describe('matchSkillGesture', () => {
	const skills = [makeSkill('code-review'), makeSkill('idea', { name: 'idea-open' })];

	it('消息开头裸 /name 命中技能', () => {
		const hit = matchSkillGesture('/code-review 请审查 src/a.ts', skills);
		expect(hit?.skill.slug).toBe('code-review');
		expect(hit?.rest).toBe('请审查 src/a.ts');
	});

	it('嵌式 /name（前后文合并为参数）命中技能', () => {
		const hit = matchSkillGesture('帮我 /code-review 覆盖 src 目录', skills);
		expect(hit?.skill.slug).toBe('code-review');
		expect(hit?.rest).toBe('帮我 覆盖 src 目录');
	});

	it('命名空间手势 <ns>/<name> 按最后一段命中 slug 或展示名', () => {
		const hit = matchSkillGesture('/ns/idea-open 开始', skills);
		expect(hit?.skill.slug).toBe('idea');
	});

	it('按展示名命中（slug 不同名）', () => {
		const hit = matchSkillGesture('/idea-open 开始', skills);
		expect(hit?.skill.slug).toBe('idea');
	});

	it('文件路径 /usr/bin 与分数 5/8 不误报', () => {
		expect(matchSkillGesture('see /usr/bin/env', skills)).toBeNull();
		expect(matchSkillGesture('about 5/8 done', skills)).toBeNull();
	});

	it('未命中清单技能的 /name 返回 null（不触发）', () => {
		expect(matchSkillGesture('/unknown-skill 开始', skills)).toBeNull();
		expect(matchSkillGesture('no slash at all', skills)).toBeNull();
	});
});

describe('prepareAgentUserTurn 裸手势触发注入全文', () => {
	it('手势命中时 skillPromptMessage 注入 SKILL.md 全文（不依赖模型 read skill://）', () => {
		const prep = prepareAgentUserTurn({
			userText: '/code-review 请审查登录模块',
			commands: [],
			skills: [makeSkill('code-review')],
			rules: [],
		});
		expect(prep.skillHitInfo?.slug).toBe('code-review');
		expect(prep.skillPromptMessage).toBeTruthy();
		expect(prep.skillPromptMessage).toContain('code-review workflow');
		expect(prep.skillPromptMessage).toContain('apply the fix');
		expect(prep.skillPromptMessage).toContain('User invoked the "code-review" skill');
		// system 侧仅触发头（指引读取资源），不含全文
		expect(prep.skillSystemBlock).toContain('#### Skill: code-review');
		expect(prep.skillSystemBlock).not.toContain('apply the fix');
		// 参数区已剥离手势 token
		expect(prep.userText).toBe('请审查登录模块');
	});

	it('手势与本地 slash 命令互斥：同名 slash 命中优先，不进入技能注入', () => {
		const commands: AgentPrepCommand[] = [{ name: 'code-review', slash: 'code-review', body: 'slash body for {{args}}', invocation: 'template' }];
		const prep = prepareAgentUserTurn({
			userText: '/code-review 参数',
			commands,
			skills: [makeSkill('code-review')],
			rules: [],
		});
		// 本地 slash 命令优先：走 slashSystemBlock/template 通道，不走技能注入（既有优先级保持）
		expect(prep.skillHitInfo).toBeNull();
		expect(prep.skillPromptMessage).toBeNull();
		expect(prep.userText).toContain('slash body');
	});

	it('无同名 slash 命令时手势正常触发（互斥仅限同名）', () => {
		const commands: AgentPrepCommand[] = [{ name: 'other-cmd', slash: 'other-cmd', body: 'other body', invocation: 'template' }];
		const prep = prepareAgentUserTurn({
			userText: '/code-review 审查登录',
			commands,
			skills: [makeSkill('code-review')],
			rules: [],
		});
		expect(prep.skillHitInfo?.slug).toBe('code-review');
		expect(prep.skillPromptMessage).toContain('code-review workflow');
	});

	it('无手势无 ./slug 时行为不变（skillPromptMessage 为 null）', () => {
		const prep = prepareAgentUserTurn({
			userText: '普通任务文本，不带任何斜杠标记',
			commands: [],
			skills: [makeSkill('code-review')],
			rules: [],
		});
		expect(prep.skillHitInfo).toBeNull();
		expect(prep.skillPromptMessage).toBeNull();
		expect(prep.userText).toBe('普通任务文本，不带任何斜杠标记');
	});
});