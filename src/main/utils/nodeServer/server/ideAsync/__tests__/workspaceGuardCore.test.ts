/**
 * workspaceGuardCore 单测：参考路径重排校验。
 */

import { reorderReferencePaths } from '../workspaceGuardCore';

describe('reorderReferencePaths', () => {
	const existing = ['d:/proj/a', 'd:/proj/b', 'd:/proj/c'];

	it('合法排列按请求顺序返回既有绝对路径', () => {
		expect(reorderReferencePaths(existing, ['d:/proj/c', 'D:\\PROJ\\A', 'd:/proj/b'])).toEqual({
			ok: true,
			refs: ['d:/proj/c', 'd:/proj/a', 'd:/proj/b'],
			unchanged: false,
		});
	});

	it('同一顺序返回 unchanged', () => {
		expect(reorderReferencePaths(existing, [...existing])).toEqual({
			ok: true,
			refs: existing,
			unchanged: true,
		});
	});

	it('数量不一致/缺项/重复项拒绝', () => {
		expect(reorderReferencePaths(existing, ['d:/proj/a'])).toEqual({ ok: false, error: 'order-mismatch' });
		expect(reorderReferencePaths(existing, ['d:/proj/a', 'd:/proj/x', 'd:/proj/c'])).toEqual({
			ok: false,
			error: 'order-mismatch',
		});
		expect(reorderReferencePaths(existing, ['d:/proj/a', 'd:/proj/a', 'd:/proj/b'])).toEqual({
			ok: false,
			error: 'order-mismatch',
		});
	});
});
