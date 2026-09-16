/**
 * 合并 composer 菜单（命令 + 技能分组）构建与前缀查询测试
 *
 * 对应修复：/ 前缀曾同时触发技能菜单与命令菜单（双面板上下裂开）；
 * 现由单一合并菜单按前缀语义排序分组（/ 命令组优先、./ 技能组优先）。
 */
import {
	buildComposerCommandMenuRows,
	getLeadingSlashCommandQuery,
	type SlashMenuRowItem,
} from '../composerSlashCommands';
import {
	isSlashCommandDomPendingUpgrade,
	isSkillInvocationDomPendingUpgrade,
} from '../composerSegments';
import type { SkillInvokeMenuItem } from '../composerSkillInvocations';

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
});
