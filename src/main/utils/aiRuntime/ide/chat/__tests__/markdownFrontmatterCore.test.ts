/**
 * markdownFrontmatterCore 测试：BOM/CRLF、YAML 引号与块标量、正文剥离。
 */
import {
	parseMarkdownFrontmatter,
	readMarkdownFrontmatterMeta,
	stripMarkdownFrontmatter,
} from '../markdownFrontmatterCore';

describe('parseMarkdownFrontmatter', () => {
	it('容忍 BOM 并解析 name/description', () => {
		const raw = ['\uFEFF---', 'name: 代码审查', 'description: "审查改动"', '---', '正文'].join('\n');
		const parsed = parseMarkdownFrontmatter(raw);
		expect(parsed.meta.name).toBe('代码审查');
		expect(parsed.meta.description).toBe('审查改动');
		expect(parsed.body).toBe('正文');
	});

	it('解析 YAML 块标量 description', () => {
		const raw = ['---', 'name: 安全扫描', 'description: |', '  第一行', '  第二行', '---', '正文'].join(
			'\n',
		);
		const parsed = parseMarkdownFrontmatter(raw);
		expect(parsed.meta.description).toBe('第一行\n第二行');
		expect(parsed.body).toBe('正文');
	});

	it('兼容 CRLF 并剥离 frontmatter', () => {
		const raw = '---\r\nname: 部署\r\ndescription: 上线流程\r\n---\r\n\r\n正文\r\n';
		expect(readMarkdownFrontmatterMeta(raw)).toEqual({ name: '部署', description: '上线流程' });
		expect(stripMarkdownFrontmatter(raw)).toBe('\r\n正文\r\n');
	});

	it('无 frontmatter 时正文原样返回', () => {
		expect(parseMarkdownFrontmatter('普通正文')).toEqual({ meta: {}, body: '普通正文' });
	});

	it('展开字面块标量并保留内部缩进（BOM + CRLF）', () => {
		const raw = [
			'\uFEFF---',
			'name: 对比',
			'description: |',
			'  第一行',
			'    缩进行',
			'  第二行',
			'---',
			'正文',
		].join('\r\n');
		const parsed = parseMarkdownFrontmatter(raw);
		expect(parsed.meta.description).toBe('第一行\n  缩进行\n第二行');
		expect(parsed.body).toBe('正文');
	});

	it('展开 |-, |+ 并去掉首尾空行', () => {
		const stripRaw = ['---', 'description: |-', '  第一行', '  第二行', '---'].join('\n');
		expect(parseMarkdownFrontmatter(stripRaw).meta.description).toBe('第一行\n第二行');

		const keepRaw = ['---', 'description: |+', '  第一行', '  第二行', '', '---'].join('\n');
		expect(parseMarkdownFrontmatter(keepRaw).meta.description).toBe('第一行\n第二行');
	});

	it('展开折叠块标量 > / >- 并保留段落空行', () => {
		const foldedRaw = ['---', 'description: >', '  折叠', '  文本', '', '  第二段', '---'].join(
			'\n',
		);
		expect(parseMarkdownFrontmatter(foldedRaw).meta.description).toBe('折叠 文本\n第二段');

		const stripFoldedRaw = ['---', 'description: >-', '  折叠', '  文本', '---'].join('\n');
		expect(parseMarkdownFrontmatter(stripFoldedRaw).meta.description).toBe('折叠 文本');
	});

	it('非法 YAML 退回无元数据且不泄漏原文', () => {
		const raw = ['---', 'name: 坏文件', 'description: |', '  第一行', '\t非法制表符', '---', '正文'].join(
			'\n',
		);
		const parsed = parseMarkdownFrontmatter(raw);
		expect(parsed.meta).toEqual({});
		expect(parsed.body).toBe('正文');
	});
});
