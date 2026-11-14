/**
 * parseFrontmatterMeta 测试：技能块头部的块标量描述展开与异常回退。
 */
import { parseFrontmatterMeta } from '../agentMessagePrepCore';

describe('parseFrontmatterMeta', () => {
	it('展开块标量 description 并保留 hide 标记', () => {
		const raw = ['---', 'name: 技能', 'description: |', '  第一行', '  第二行', 'hide: true', '---', '正文'].join(
			'\n',
		);
		expect(parseFrontmatterMeta(raw)).toEqual({
			name: '技能',
			description: '第一行\n第二行',
			hide: true,
		});
	});

	it('description 为裸块标量标记时不输出描述', () => {
		const raw = ['---', 'name: 技能', 'description: |', '---', '正文'].join('\n');
		expect(parseFrontmatterMeta(raw)).toEqual({ name: '技能' });
	});

	it('非法 YAML 退回空元数据且不泄漏原文', () => {
		const raw = ['---', '\t非法制表符', 'description: |', '  第一行', '---', '正文'].join('\n');
		expect(parseFrontmatterMeta(raw)).toEqual({});
	});
});
