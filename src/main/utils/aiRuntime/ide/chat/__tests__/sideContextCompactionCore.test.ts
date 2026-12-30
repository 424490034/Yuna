/**
 * 侧边对话上下文压缩判定测试：短上下文直通，长上下文才压缩。
 */

import {
	SIDE_CONTEXT_COMPRESSED_MAX_CHARS,
	SIDE_CONTEXT_RAW_PASSTHROUGH_MAX_CHARS,
	clampSideContextDigest,
	shouldCompressSideContextDigest,
} from '../sideContextCompactionCore';

describe('sideContextCompactionCore', () => {
	it('空内容与恰好等于阈值的原文不需要压缩', () => {
		expect(shouldCompressSideContextDigest('')).toBe(false);
		expect(shouldCompressSideContextDigest('   ')).toBe(false);
		expect(
			shouldCompressSideContextDigest('字'.repeat(SIDE_CONTEXT_RAW_PASSTHROUGH_MAX_CHARS)),
		).toBe(false);
	});

	it('超过阈值一个字符即进入后台压缩', () => {
		expect(
			shouldCompressSideContextDigest('字'.repeat(SIDE_CONTEXT_RAW_PASSTHROUGH_MAX_CHARS + 1)),
		).toBe(true);
	});

	it('压缩输出去除首尾空白并截到 200 字', () => {
		expect(clampSideContextDigest('  摘要正文  ')).toBe('摘要正文');
		expect(clampSideContextDigest('字'.repeat(SIDE_CONTEXT_COMPRESSED_MAX_CHARS + 20))).toBe(
			'字'.repeat(SIDE_CONTEXT_COMPRESSED_MAX_CHARS),
		);
	});
});
