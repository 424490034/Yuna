/**
 * lspRequestCoordinator 单测：请求 id 递增、旧令牌失效与按键隔离。
 */
import { LspRequestCoordinator, lspRequestKey } from '../lspRequestCoordinator';

describe('LspRequestCoordinator', () => {
	it('同键后发请求使先发令牌失效（晚到旧响应被识别为过期）', () => {
		const coordinator = new LspRequestCoordinator();
		const key = lspRequestKey('file:///ws/a.py', 'completion', 1, 1);
		const first = coordinator.begin(key);
		const second = coordinator.begin(key);
		expect(second.id).toBeGreaterThan(first.id);
		expect(coordinator.isLatest(first)).toBe(false);
		expect(coordinator.isLatest(second)).toBe(true);
	});

	it('不同键互不取消（uri / 动作 / 位置参与键）', () => {
		const coordinator = new LspRequestCoordinator();
		const completion = coordinator.begin(lspRequestKey('file:///ws/a.py', 'completion', 1, 1));
		const hover = coordinator.begin(lspRequestKey('file:///ws/a.py', 'hover', 1, 1));
		const otherLine = coordinator.begin(lspRequestKey('file:///ws/a.py', 'completion', 2, 1));
		expect(coordinator.isLatest(completion)).toBe(true);
		expect(coordinator.isLatest(hover)).toBe(true);
		expect(coordinator.isLatest(otherLine)).toBe(true);
	});

	it('完成旧令牌不会清除后来者的登记', () => {
		const coordinator = new LspRequestCoordinator();
		const key = lspRequestKey('file:///ws/a.py', 'hover', 3, 5);
		const first = coordinator.begin(key);
		const second = coordinator.begin(key);
		coordinator.complete(first);
		expect(coordinator.isLatest(second)).toBe(true);
		coordinator.complete(second);
		expect(coordinator.isLatest(second)).toBe(false);
	});

	it('reset 清空全部登记', () => {
		const coordinator = new LspRequestCoordinator();
		const token = coordinator.begin(lspRequestKey('file:///ws/a.py', 'completion', 1, 1));
		coordinator.reset();
		expect(coordinator.isLatest(token)).toBe(false);
	});
});
