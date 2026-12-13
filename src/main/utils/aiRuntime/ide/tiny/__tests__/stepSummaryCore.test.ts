/** 工具步摘要清洗用例：去前缀/引号/句号、首行、截断、空值。 */

import {
	STEP_CAPTION_MAX_WIDTH,
	STEP_SUMMARY_MARKER,
	normalizeStepCaption,
	safeCaptionHead,
} from '../stepSummaryCore';

describe('normalizeStepCaption', () => {
	it('取首个非空行并去末尾句号', () => {
		expect(normalizeStepCaption('\n\n2 tests failed: parseConfig rejects empty YAML.')).toBe(
			'2 tests failed: parseConfig rejects empty YAML',
		);
	});

	it('去掉列表前缀与 Summary 标签', () => {
		expect(normalizeStepCaption('- Summary: Build started in the background')).toBe(
			'Build started in the background',
		);
	});

	it('去掉包裹引号', () => {
		expect(normalizeStepCaption('"Repo still exists"')).toBe('Repo still exists');
	});

	it('去除多余空白折叠为单空格', () => {
		expect(normalizeStepCaption('  added   a   setting  ')).toBe('added a setting');
	});

	it('空回复返回 undefined', () => {
		expect(normalizeStepCaption('   \n  \n')).toBeUndefined();
	});

	it('超长截断到最大宽度并加省略号', () => {
		const long = 'x'.repeat(STEP_CAPTION_MAX_WIDTH + 20);
		const out = normalizeStepCaption(long)!;
		expect(out.endsWith('…')).toBe(true);
		expect(out.length).toBe(STEP_CAPTION_MAX_WIDTH);
	});

	it('标记常量存在', () => {
		expect(STEP_SUMMARY_MARKER.length).toBeGreaterThan(0);
	});
});

describe('safeCaptionHead', () => {
	it('短文本原样返回', () => {
		expect(safeCaptionHead('abc', 10)).toBe('abc');
	});

	it('不切断代理对', () => {
		// 「😀」占两个 UTF-16 单元，切在第 1 个单元时应退一位
		expect(safeCaptionHead('😀x', 1)).toBe('');
	});
});
