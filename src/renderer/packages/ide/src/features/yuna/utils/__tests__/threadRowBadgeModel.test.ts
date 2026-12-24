/**
 * 会话行徽标模型测试：
 * 验证优先级排序、数据缺失隐藏、状态互斥与同行裁剪，确保徽标不重复堆叠。
 */
import {
	THREAD_BADGE_MAX_VISIBLE,
	resolveThreadBadges,
	type ThreadBadgeInput,
} from '../../../../../../agent-chat/src/utils/threadRowBadgeModel';

/** 读取徽标 kind 序列（便于断言优先级） */
function kinds(input: ThreadBadgeInput): string[] {
	return resolveThreadBadges(input).map((badge) => badge.kind);
}

describe('resolveThreadBadges', () => {
	it('按 Current > Fork > 状态 > Pinned 顺序排列', () => {
		expect(
			kinds({
				isCurrent: true,
				isFork: true,
				turnStatus: 'error',
				pinned: true,
			}),
		).toEqual(['current', 'fork', 'error'].slice(0, THREAD_BADGE_MAX_VISIBLE));
	});

	it('数据缺失的徽标不渲染', () => {
		expect(kinds({ isCurrent: false, isFork: false })).toEqual([]);
		expect(resolveThreadBadges({ isCurrent: false })).toEqual([]);
	});

	it('三种状态互斥且映射到对应徽标', () => {
		expect(kinds({ isCurrent: false, turnStatus: 'interrupted' })).toEqual(['interrupted']);
		expect(kinds({ isCurrent: false, turnStatus: 'error' })).toEqual(['error']);
		expect(kinds({ isCurrent: false, turnStatus: 'aborted' })).toEqual(['aborted']);
	});

	it('非法状态值视为缺失，不渲染状态徽标', () => {
		const invalid = { isCurrent: false, turnStatus: 'pending' } as unknown as ThreadBadgeInput;
		expect(kinds(invalid)).toEqual([]);
	});

	it('徽标种类不重复', () => {
		const result = resolveThreadBadges({
			isCurrent: true,
			isFork: true,
			turnStatus: 'aborted',
			pinned: true,
		});
		const unique = new Set(result.map((badge) => badge.kind));
		expect(unique.size).toBe(result.length);
	});

	it('低优先级 Pinned 在堆叠超限时被裁剪', () => {
		expect(kinds({ isCurrent: true, isFork: true, turnStatus: 'error', pinned: true })).toEqual([
			'current',
			'fork',
			'error',
		]);
		expect(kinds({ isCurrent: false, isFork: false, turnStatus: 'error', pinned: true })).toEqual([
			'error',
			'pinned',
		]);
	});
});
