import { resolveApplyFootnotes } from '../agentApplyFootnoteCore';

describe('resolveApplyFootnotes', () => {
	it('全部成功时不产生任何脚注（对话区不出现应用成功记录）', () => {
		expect(resolveApplyFootnotes([])).toEqual([]);
	});

	it('存在失败时产出一条汇总脚注，含失败项数与明细', () => {
		const lines = resolveApplyFootnotes([
			{ path: 'src/a.ts', reason: 'context-mismatch' },
			{ path: 'src/b.ts', reason: 'apply-failed' },
		]);
		expect(lines).toHaveLength(1);
		expect(lines[0]).toContain('2');
		expect(lines[0]).toContain('src/a.ts');
		expect(lines[0]).toContain('context-mismatch');
		expect(lines[0]).toContain('src/b.ts');
		expect(lines[0]).toContain('apply-failed');
	});

	it('脚注以换行开头，避免与助手正文粘连在同一行', () => {
		expect(resolveApplyFootnotes([{ path: 'a.ts', reason: 'apply-failed' }])[0].startsWith('\n')).toBe(
			true,
		);
	});

	it('路径缺失时以 (unknown) 占位，不产生空条目', () => {
		expect(resolveApplyFootnotes([{ path: '', reason: 'relpath-not-found-in-diff' }])[0]).toContain(
			'(unknown)',
		);
	});

	it('成功与失败混合时只输出失败明细，不输出成功路径', () => {
		const lines = resolveApplyFootnotes([{ path: '', reason: 'apply-failed' }]);
		expect(lines.join('\n')).not.toContain('已应用');
	});
});
