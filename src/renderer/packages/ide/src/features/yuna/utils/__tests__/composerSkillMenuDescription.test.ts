/**
 * 技能菜单描述测试：frontmatter 不进入描述回退。
 */
import { skillMenuDescription } from '../../../../../../agent-chat/src/utils/composerSkillInvocations';

describe('skillMenuDescription', () => {
	it('优先使用 frontmatter description', () => {
		expect(
			skillMenuDescription({ description: '审查改动', content: '---\nname: x\n---\n正文' }),
		).toBe('审查改动');
	});

	it('description 为空时回退正文且剥离 frontmatter', () => {
		const content = '---\nname: 代码审查\ndescription:\n---\n审查改动正文';
		expect(skillMenuDescription({ description: '', content })).toBe('审查改动正文');
	});

	it('容忍 BOM 前缀的 frontmatter', () => {
		const content = '\uFEFF---\nname: x\ndescription: y\n---\n正文';
		expect(skillMenuDescription({ content })).toBe('正文');
	});

	it('裸块标量标记不进入菜单描述并回退正文', () => {
		const content = '---\nname: x\ndescription: |\n---\n正文描述';
		expect(skillMenuDescription({ description: '|', content })).toBe('正文描述');
	});

	it('清洗残留块标量文本为单行描述', () => {
		expect(
			skillMenuDescription({ description: '|\n  第一行\n    缩进行\n  第二行' }),
		).toBe('第一行 缩进行 第二行');
	});

	it('折叠普通多行描述并压缩空白', () => {
		expect(skillMenuDescription({ description: '第一行\r\n\r\n第二行' })).toBe('第一行 第二行');
	});

	it('清洗 description 中残留的 markdown 标题', () => {
		expect(
			skillMenuDescription({ description: '## 触发条件\n\n使用 LSP 工具。' }),
		).toBe('使用 LSP 工具。');
	});

	it('无 description 时取正文首个非标题段落', () => {
		const content = '# 标题\n\n## 触发条件\n\n第一段描述。\n\n第二段描述。';
		expect(skillMenuDescription({ content })).toBe('第一段描述。');
	});

	it('正文只有标题时描述为空串', () => {
		expect(skillMenuDescription({ content: '## 触发条件\n## 执行步骤' })).toBe('');
	});
});
