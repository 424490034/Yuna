import { shouldSwitchByWheel, type WheelSwitchInput } from '../../tabs/wheelTabSwitch';

/** 基准输入：无修饰键、未开设置、时间基准 1000 */
const base = (over: Partial<WheelSwitchInput>): WheelSwitchInput => ({
	now: 1000,
	lastSwitchTime: 0,
	deltaX: 0,
	deltaY: 0,
	shiftKey: false,
	scrollToSwitchTabs: false,
	...over,
});

describe('wheelTabSwitch', () => {
	it('官方默认（设置关）：无 Shift 不切换', () => {
		expect(shouldSwitchByWheel(base({})).switch).toBe(false);
	});

	it('官方默认：Shift+滚轮切换，负 delta=上一个', () => {
		const r = shouldSwitchByWheel(base({ shiftKey: true, deltaY: -3 }));
		expect(r.switch).toBe(true);
		expect(r.direction).toBe(-1);
	});

	it('设置开：直接滚轮切换；Shift 反而禁用（官方语义反转）', () => {
		expect(shouldSwitchByWheel(base({ scrollToSwitchTabs: true, deltaY: 3 })).switch).toBe(true);
		expect(shouldSwitchByWheel(base({ scrollToSwitchTabs: true, shiftKey: true, deltaY: 3 })).switch).toBe(false);
	});

	it('150ms 节流放宽：now-last ≥ 150-2*|delta| 时放行', () => {
		// now-last=148，阈值=150-2*1.6≈146.8 → 放行
		expect(shouldSwitchByWheel(base({ now: 148, shiftKey: true, deltaY: 1.6 })).switch).toBe(true);
		// now-last=100，阈值=150-2*3=144 → 抑制
		expect(shouldSwitchByWheel(base({ now: 100, shiftKey: true, deltaY: 3 })).switch).toBe(false);
	});

	it('节流窗口内不切换', () => {
		// now-last=40 < 150-2*(|0|+|3|)=144 → 抑制
		expect(shouldSwitchByWheel(base({ now: 40, shiftKey: true, deltaY: 3 })).switch).toBe(false);
	});

	it('delta 过小（≤1.5 距离阈值）忽略', () => {
		expect(shouldSwitchByWheel(base({ shiftKey: true, deltaX: 1, deltaY: 0.4 })).switch).toBe(false);
		expect(shouldSwitchByWheel(base({ shiftKey: true, deltaX: 1, deltaY: 0.6 })).direction).toBe(1);
	});

	it('方向判定：delta 和为正=下一个（1），为负=上一个（-1）', () => {
		expect(shouldSwitchByWheel(base({ shiftKey: true, deltaX: 2, deltaY: 0 })).direction).toBe(1);
		expect(shouldSwitchByWheel(base({ shiftKey: true, deltaX: -3, deltaY: 0 })).direction).toBe(-1);
	});

	it('正常间隔（≥150ms）放行', () => {
		expect(shouldSwitchByWheel(base({ shiftKey: true, deltaY: 3 })).switch).toBe(true);
	});
});
