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
});
