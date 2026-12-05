/**
 * 自动重试倒计时格式化测试：
 * 无 deadline 返回 null；剩余时间向上取整为秒；已过期归零。
 */
import { computeRetryRemainingSeconds } from '../autoRetryStatus';

describe('computeRetryRemainingSeconds 倒计时格式化', () => {
	it('无 deadline 返回 null（只显示次数/原因）', () => {
		expect(computeRetryRemainingSeconds(undefined, 1000)).toBeNull();
	});

	it('剩余时间向上取整为秒', () => {
		expect(computeRetryRemainingSeconds(6000, 1000)).toBe(5);
		expect(computeRetryRemainingSeconds(6001, 1000)).toBe(6);
	});

	it('已过期归零', () => {
		expect(computeRetryRemainingSeconds(1000, 5000)).toBe(0);
		expect(computeRetryRemainingSeconds(1000, 1000)).toBe(0);
	});
});
