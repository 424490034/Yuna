/**
 * 合并 composer 菜单（命令 + 技能分组）构建与前缀查询测试
 *
 * 对应修复：/ 前缀曾同时触发技能菜单与命令菜单（双面板上下裂开）；
 * 现由单一合并菜单按前缀语义排序分组（/ 命令组优先、./ 技能组优先）。
 */
import {
	buildComposerCommandMenuRows,
	getLeadingSlashCommandQuery,
	getSlashCommandTriggerAtCaret,
	mergeSlashMenuEntries,
	mergeSlashMenuEntriesWithTemplates,
	promptTemplatesToSlashMenuEntries,
	renderPromptTemplateBody,
	resolveSlashMenuRow,
	slashMenuEntryLabel,
	type SlashMenuRowItem,
} from '../../../../../../agent-chat/src/utils/composerSlashCommands';
import {
	isSlashCommandDomPendingUpgrade,
	isSkillInvocationDomPendingUpgrade,
} from '../../../../../../agent-chat/src/utils/composerSegments';
import type { SkillInvokeMenuItem } from '../../../../../../agent-chat/src/utils/composerSkillInvocations';

const commandRows: SlashMenuRowItem[] = [
	{
		id: 'create-skill',
		name: 'create-skill',
		insert: { type: 'chip', chip: 'create-skill' },
		source: 'builtin',
		label: '/create-skill',
		description: '创建 Skill',
	},
];

const skillItems: SkillInvokeMenuItem[] = [
	{ id: 'docx', slug: 'docx', name: 'Word Suite', description: 'Manipulate Word documents' },
];

describe('buildComposerCommandMenuRows', () => {
	it('非 preferSkills：命令组在前，技能组在后，各带分组标题', () => {
		const rows = buildComposerCommandMenuRows({
			commandRows,
			skillItems,
			preferSkills: false,
			labels: { commands: '命令', skills: '技能' },
		});

		expect(rows.map((r) => r.kind)).toEqual(['header', 'command', 'header', 'skill']);
		expect(rows[0]).toMatchObject({ kind: 'header', label: '命令' });
		expect(rows[2]).toMatchObject({ kind: 'header', label: '技能' });
	});

	it('preferSkills（./ 前缀）：技能组翻到最前', () => {
		const rows = buildComposerCommandMenuRows({
			commandRows,
			skillItems,
			preferSkills: true,
			labels: { commands: '命令', skills: '技能' },
		});

		expect(rows.map((r) => r.kind)).toEqual(['header', 'skill', 'header', 'command']);
	});

	it('空分组不出现（含标题不悬空）', () => {
		const rows = buildComposerCommandMenuRows({
			commandRows,
			skillItems: [],
			preferSkills: false,
			labels: { commands: '命令', skills: '技能' },
		});

		expect(rows.map((r) => r.kind)).toEqual(['header', 'command']);
	});

	it('两组全空返回空数组（菜单走无匹配空态）', () => {
		const rows = buildComposerCommandMenuRows({
			commandRows: [],
			skillItems: [],
			preferSkills: false,
			labels: { commands: '命令', skills: '技能' },
		});

		expect(rows).toEqual([]);
	});
});

describe('getLeadingSlashCommandQuery 合并前缀', () => {
	it('单 / 前缀返回命令查询词', () => {
		expect(getLeadingSlashCommandQuery('/cre', '/cre')).toBe('cre');
	});

	it('./ 前缀返回技能查询词（合并菜单同样触发）', () => {
		expect(getLeadingSlashCommandQuery('./doc', './doc')).toBe('doc');
		expect(getLeadingSlashCommandQuery('./', './')).toBe('');
	});

	it('// 转义不触发', () => {
		expect(getLeadingSlashCommandQuery('//x', '//x')).toBeNull();
	});

	it('光标进入参数区（token 后有空格）不再返回查询词', () => {
		expect(getLeadingSlashCommandQuery('/cre done', '/cre ')).toBeNull();
		expect(getLeadingSlashCommandQuery('./doc done', './doc ')).toBeNull();
	});

	it('中文输入法全角变体可触发：／ 与 。／ ／．组合', () => {
		// info 中文标点模式下按 / 产出全角 ／（U+FF0F），按 . 产出 。（U+3002）或 ．（U+FF0E）
		expect(getLeadingSlashCommandQuery('／cre', '／cre')).toBe('cre');
		expect(getLeadingSlashCommandQuery('。／', '。／')).toBe('');
		expect(getLeadingSlashCommandQuery('．／doc', '．／doc')).toBe('doc');
		expect(getLeadingSlashCommandQuery('。/doc', '。/doc')).toBe('doc');
	});

	it('非触发字符（如句号单独出现）不返回查询词', () => {
		expect(getLeadingSlashCommandQuery('。', '。')).toBeNull();
		expect(getLeadingSlashCommandQuery('普通文本', '普通文本')).toBeNull();
	});
});

describe('getSlashCommandTriggerAtCaret 任意位置触发', () => {
	it('开头 / 仍可触发', () => {
		expect(getSlashCommandTriggerAtCaret('/cre', 4)).toEqual({
			start: 0,
			end: 4,
			query: 'cre',
			dotSlash: false,
		});
	});

	it('句中 / 可触发且只替换令牌本身', () => {
		const text = 'please run /skill now';
		const caret = text.indexOf('/skill') + '/skill'.length;
		expect(getSlashCommandTriggerAtCaret(text, caret)).toEqual({
			start: text.indexOf('/skill'),
			end: text.indexOf('/skill') + '/skill'.length,
			query: 'skill',
			dotSlash: false,
		});
	});

	it('句中 ./ 走技能组语义', () => {
		const text = 'please run ./doc now';
		const caret = text.indexOf('./doc') + './doc'.length;
		const trigger = getSlashCommandTriggerAtCaret(text, caret);
		expect(trigger?.dotSlash).toBe(true);
		expect(trigger?.query).toBe('doc');
	});

	it('光标在令牌中间时 query 截止到光标、替换范围含余部', () => {
		const text = 'please run /skill now';
		const caret = text.indexOf('/skill') + 3;
		const trigger = getSlashCommandTriggerAtCaret(text, caret);
		expect(trigger?.query).toBe('sk');
		expect(trigger?.start).toBe(text.indexOf('/skill'));
		expect(trigger?.end).toBe(text.indexOf('/skill') + '/skill'.length);
	});

	it('URL 与非边界斜杠不触发', () => {
		expect(getSlashCommandTriggerAtCaret('see https://example.com', 24)).toBeNull();
		expect(getSlashCommandTriggerAtCaret('a/b', 3)).toBeNull();
	});

	it('// 转义不触发', () => {
		expect(getSlashCommandTriggerAtCaret('//x', 3)).toBeNull();
	});
});

describe('DSH 运行时命令并入 slash 菜单', () => {
	it('菜单包含 /compact 与 /goal（agent 会话可手动压缩）', () => {
		const merged = mergeSlashMenuEntries(undefined);
		const names = merged.map((e) => e.name);
		expect(names).toContain('compact');
		expect(names).toContain('goal');
		expect(merged.find((e) => e.name === 'compact')).toMatchObject({
			source: 'builtin',
			insert: { type: 'chip', chip: 'compact' },
		});
	});

	it('用户同名命令优先，运行时命令不重复出现', () => {
		const userCommands = [{ id: 'u1', name: '压缩', slash: 'compact', body: 'x' }];
		const merged = mergeSlashMenuEntries(userCommands);
		const compactEntries = merged.filter((e) => e.name === 'compact');
		expect(compactEntries).toHaveLength(1);
		expect(compactEntries[0]?.source).toBe('user');
	});
});

describe('内置命令元数据透传', () => {
  it('loop 暴露 inlineHint 与子命令，export 暴露参数提示', () => {
    const merged = mergeSlashMenuEntries(undefined);
    const loop = merged.find((entry) => entry.name === 'loop');
    const exportEntry = merged.find((entry) => entry.name === 'export');
    expect(loop?.inlineHint).toContain('stop');
    expect(loop?.subcommands?.map((item) => item.name)).toContain('stop');
    expect(exportEntry?.inlineHint).toContain('md');
  });

  it('菜单行解析保留提示与子命令元数据', () => {
    const merged = mergeSlashMenuEntries(undefined);
    const loop = merged.find((entry) => entry.name === 'loop');
    expect(loop).toBeDefined();
    const row = resolveSlashMenuRow(loop!, (key) => key);
    expect(row.inlineHint).toContain('stop');
    expect(row.subcommands?.[0]?.description).toBeTruthy();
  });
});

describe('提示词模板并入 slash 菜单', () => {
	const templates = [
		{ name: 'review-code', displayName: '评审代码', description: '按团队规范评审当前改动', body: '请评审当前工作区改动…' },
		{ name: 'write-test', displayName: 'write-test', description: '', body: '为指定文件编写单元测试…' },
	];

	it('模板转为菜单项：text 插入 + prompt 来源 + label 为 /name', () => {
		const entries = promptTemplatesToSlashMenuEntries(templates, new Set());
		expect(entries.map((e) => e.name)).toEqual(['review-code', 'write-test']);
		expect(entries[0]).toMatchObject({ source: 'prompt', insert: { type: 'text', text: '请评审当前工作区改动…' } });
		expect(slashMenuEntryLabel(entries[0])).toBe('/review-code');
		expect(entries[1]?.descriptionLiteral).toBe('write-test');
	});

	it('已被内置/用户命令占用的名字不再注入模板', () => {
		const entries = promptTemplatesToSlashMenuEntries(templates, new Set(['review-code']));
		expect(entries.map((e) => e.name)).toEqual(['write-test']);
	});

	it('mergeSlashMenuEntriesWithTemplates 合并顺序：内置 > 用户 > 模板，模板补位', () => {
		const userCommands = [
			{ id: 'u1', name: 'My Cmd', slash: 'review-code', body: '用户命令优先' },
		];
		const merged = mergeSlashMenuEntriesWithTemplates(userCommands, templates);
		const reviewEntries = merged.filter((e) => e.name === 'review-code');
		expect(reviewEntries).toHaveLength(1);
		expect(reviewEntries[0]?.source).toBe('user');
		expect(merged.some((e) => e.name === 'write-test' && e.source === 'prompt')).toBe(true);
	});

	it('空模板清单不产生模板条目', () => {
		const merged = mergeSlashMenuEntriesWithTemplates(undefined, []);
		expect(merged.every((e) => e.source !== 'prompt')).toBe(true);
	});
});

describe('客户端动作命令并入 slash 菜单', () => {
	it('设置类命令作为动作项出现', () => {
		const merged = mergeSlashMenuEntries(undefined);
		const settingsEntry = merged.find((entry) => entry.name === 'settings');
		expect(settingsEntry?.insert).toEqual({
			type: 'action',
			action: { kind: 'open-settings', nav: 'general' },
		});
	});

	it('用户命令与客户端动作同名时不重复出现', () => {
		const userCommands = [{ id: 'u1', name: '设置', slash: 'settings', body: 'x' }];
		const merged = mergeSlashMenuEntries(userCommands);
		expect(merged.filter((entry) => entry.name === 'settings')).toHaveLength(1);
	});

	it('MCP 补位项同名不覆盖既有命令', () => {
		const extras = [
			{
				id: 'mcp-prompt-1',
				name: 'mcp:github:review',
				descriptionLiteral: 'MCP 提示模板',
				insert: {
					type: 'mcp-prompt' as const,
					serverId: 'srv-1',
					serverName: 'GitHub',
					promptName: 'review',
				},
				source: 'prompt' as const,
			},
		];
		const merged = mergeSlashMenuEntriesWithTemplates(undefined, [], extras);
		expect(merged.filter((entry) => entry.name === 'mcp:github:review')).toHaveLength(1);
	});
});

describe('renderPromptTemplateBody 模板宏', () => {	it('含 {{args}} 占位符：余文注入占位符（多处全替换）', () => {
		expect(renderPromptTemplateBody('请评审 {{args}} 的改动，输出 {{args}} 的风险', 'src/a.ts')).toBe(
			'请评审 src/a.ts 的改动，输出 src/a.ts 的风险',
		);
	});

	it('占位符存在但余文为空：占位符替换为空串', () => {
		expect(renderPromptTemplateBody('请评审 {{args}}', '  ')).toBe('请评审 ');
	});

	it('无占位符：正文后拼接余文；余文为空返回原正文', () => {
		expect(renderPromptTemplateBody('评审正文', 'src/a.ts')).toBe('评审正文\n\nsrc/a.ts');
		expect(renderPromptTemplateBody('评审正文', '')).toBe('评审正文');
	});
});

describe('菜单选中后 DOM 升级放行判定', () => {
	const skillSegments = [{ id: 's1', kind: 'skill' as const, slug: 'docx', name: 'Word Suite' }];
	const commandSegments = [{ id: 'c1', kind: 'command' as const, command: 'create-skill' }];
	const textSeg = (text: string) => [{ id: 't1', kind: 'text' as const, text }];

	it('单 / 触发态选技能行：DOM 为纯 / 时放行升级', () => {
		expect(isSkillInvocationDomPendingUpgrade(skillSegments, textSeg('/'))).toBe(true);
	});

	it('/查询词 态选技能行：余文一致时放行升级', () => {
		expect(isSkillInvocationDomPendingUpgrade(skillSegments, textSeg('/docx'))).toBe(true);
		// info 真实菜单选择场景：props 含 chip + tail 文本（applySlashSelection 产物）
		const withTail = [
			{ id: 's1', kind: 'skill' as const, slug: 'docx', name: 'Word Suite' },
			{ id: 't9', kind: 'text' as const, text: '帮我转 PDF' },
		];
		expect(isSkillInvocationDomPendingUpgrade(withTail, textSeg('/docx 帮我转 PDF'))).toBe(true);
	});

	it('/ 查询词与技能无关时不放行', () => {
		expect(isSkillInvocationDomPendingUpgrade(skillSegments, textSeg('/other tail'))).toBe(false);
	});

	it('./ 前缀态选技能行：原有路径仍放行', () => {
		expect(isSkillInvocationDomPendingUpgrade(skillSegments, textSeg('./docx'))).toBe(true);
	});

	it('./ 触发态选命令行：放行升级（对称场景）', () => {
		expect(isSlashCommandDomPendingUpgrade(commandSegments, textSeg('./'))).toBe(true);
		expect(isSlashCommandDomPendingUpgrade(commandSegments, textSeg('./create-skill'))).toBe(true);
	});

	it('单 / 态选命令行：原有路径仍放行', () => {
		expect(isSlashCommandDomPendingUpgrade(commandSegments, textSeg('/'))).toBe(true);
		expect(isSlashCommandDomPendingUpgrade(commandSegments, textSeg('/cr'))).toBe(true);
	});

	it('MCP 提示命令后的位置参数纳入查询与替换范围', () => {
		const text = '/mcp:github:review src/app.ts mode=strict';
		const trigger = getSlashCommandTriggerAtCaret(text, text.length);
		expect(trigger?.query).toBe('mcp:github:review src/app.ts mode=strict');
		expect(trigger?.end).toBe(text.length);
	});
});
