/**
 * 提交信息归一化与校验测试：NFC、空白折叠、类型/作用域/长度、Fixes 去重。
 */

import { composeMessage } from '../commitMessageCore';

describe('提交信息归一化', () => {
	it('NFC 归一化并保留中文与重音字符', () => {
		const message = composeMessage({ subject: 'feat: cafe\u0301 提交' });
		expect(message).toBe('feat: café 提交\n');
	});

	it('合法 type 与 scope 归一化输出', () => {
		const message = composeMessage({ subject: 'feat(omp): hunk 校验' });
		expect(message).toBe('feat(omp): hunk 校验\n');
	});

	it('去除正文首尾空白并折叠连续空行', () => {
		const message = composeMessage({ subject: 'feat: body', body: '\n\n第一段\n\n\n\n第二段  \n\n' });
		expect(message).toBe('feat: body\n\n第一段\n\n第二段\n');
	});

	it('主题含换行时拒绝', () => {
		expect(() => composeMessage({ subject: 'feat: one\ntwo' })).toThrow(/single line/);
	});

	it('非法 type 拒绝并列出允许类型', () => {
		expect(() => composeMessage({ subject: 'wip: nope' })).toThrow(/Unsupported commit type/);
	});

	it('非法 scope 拒绝', () => {
		expect(() => composeMessage({ subject: 'feat(bad scope): nope' })).toThrow(/scope/i);
	});

	it('空 scope 拒绝', () => {
		expect(() => composeMessage({ subject: 'feat(): nope' })).toThrow(/scope/i);
	});

	it('大写 scope 拒绝', () => {
		expect(() => composeMessage({ subject: 'feat(Core): nope' })).toThrow(/scope/i);
	});

	it('两段式小写 scope 可用', () => {
		expect(composeMessage({ subject: 'feat(core/git): ok' })).toBe('feat(core/git): ok\n');
	});

	it('超长主题拒绝', () => {
		expect(() => composeMessage({ subject: `feat: ${'x'.repeat(80)}` })).toThrow(/too long/);
	});

	it('正文行宽超限拒绝', () => {
		expect(() => composeMessage({ subject: 'docs: wide', body: 'x'.repeat(101) })).toThrow(/body line 1 is too long/);
	});

	it('Fixes 尾注按规范化值去重', () => {
		const message = composeMessage({ subject: 'fix: dedupe', fixes: [12, '12', '#12', 12] });
		expect(message).toBe('fix: dedupe\n\nFixes #12\n');
	});

	it('正文已有 Fixes 时不再重复追加', () => {
		const message = composeMessage({ subject: 'fix: body fixes', body: '说明\n\nFixes #7', fixes: ['#7', 8] });
		expect(message).toBe('fix: body fixes\n\n说明\n\nFixes #7\n\nFixes #8\n');
	});
});
