/**
 * revealWithTimeout 单测：定位尝试状态机——rAF 持续尝试、成功即清空、超时（5s）才放弃并告警；
 * 行数稳定检测：内容行数连续 N 帧不变且仍不足目标行时，判定加载完成并以钳制末行方式定位。
 */
import { jest } from '@jest/globals';
import {
	REVEAL_ATTEMPT_TIMEOUT_MS,
	revealWithTimeout,
	type RevealAttemptTarget,
} from '../revealWithTimeout';

/** 构造 rAF/定时器桩（手动推进） */
function makeRafStub() {
	const callbacks = new Map<number, () => void>();
	let nextId = 1;
	const raf = (cb: () => void): number => {
		const id = nextId++;
		callbacks.set(id, cb);
		return id;
	};
	const cancel = (id: number): void => {
		callbacks.delete(id);
	};
	/** 执行当前所有帧回调（模拟一帧） */
	const tick = (): void => {
		const items = [...callbacks.entries()];
		callbacks.clear();
		for (const [, cb] of items) {
			cb();
		}
	};
	return { raf, cancel, tick, pendingCount: () => callbacks.size };
}

/** 构造定位目标桩（apply 返回 true 表示应用成功；行数经 getter 可变） */
function makeTarget(getLineCount: () => number | null): RevealAttemptTarget {
	return {
		isReady: () => getLineCount() != null,
		lineCount: () => getLineCount() ?? 0,
		apply: jest.fn(() => true),
	};
}

describe('revealWithTimeout', () => {
	beforeEach(() => {
		jest.useFakeTimers();
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	it('模型就绪：首帧即应用并返回成功', () => {
		const rafStub = makeRafStub();
		const target = makeTarget(() => 50);
		const done = jest.fn();
		revealWithTimeout({ requestFrame: rafStub.raf, cancelFrame: rafStub.cancel, now: () => 0 }, target, done);
		rafStub.tick();
		expect(target.apply).toHaveBeenCalledTimes(1);
		expect(done).toHaveBeenCalledWith(true);
	});

	it('模型未就绪：持续重试直到就绪（不静默丢弃）', () => {
		const rafStub = makeRafStub();
		let lineCount: number | null = null;
		const target = makeTarget(() => lineCount);
		const done = jest.fn();
		revealWithTimeout({ requestFrame: rafStub.raf, cancelFrame: rafStub.cancel, now: () => 0 }, target, done);
		rafStub.tick();
		rafStub.tick();
		expect(target.apply).not.toHaveBeenCalled();
		expect(rafStub.pendingCount()).toBe(1);
		lineCount = 50;
		rafStub.tick();
		expect(target.apply).toHaveBeenCalledTimes(1);
		expect(done).toHaveBeenCalledWith(true);
	});

	it('超时（5 秒）后才放弃：回调 false 并输出告警，帧循环停止', () => {
		const rafStub = makeRafStub();
		let clockNow = 0;
		const target = makeTarget(() => null);
		const done = jest.fn();
		revealWithTimeout(
			{ requestFrame: rafStub.raf, cancelFrame: rafStub.cancel, now: () => clockNow },
			target,
			done,
		);
		// 未到超时：多帧推进仍持续尝试
		for (let i = 0; i < 10; i++) {
			clockNow += 400;
			rafStub.tick();
		}
		expect(rafStub.pendingCount()).toBe(1);
		// 跨过超时阈值后再尝试一帧：放弃
		clockNow += 1200;
		rafStub.tick();
		expect(done).toHaveBeenCalledWith(false);
		expect(rafStub.pendingCount()).toBe(0);
	});

	it('达到超时阈值恰好就绪：仍执行应用（边界）', () => {
		const rafStub = makeRafStub();
		let clockNow = 0;
		let lineCount: number | null = null;
		const target = makeTarget(() => lineCount);
		const done = jest.fn();
		revealWithTimeout(
			{ requestFrame: rafStub.raf, cancelFrame: rafStub.cancel, now: () => clockNow },
			target,
			done,
		);
		// info 就绪判定优先于超时判定：到达阈值但模型已就绪时仍应执行应用
		clockNow = REVEAL_ATTEMPT_TIMEOUT_MS - 1;
		rafStub.tick();
		clockNow = REVEAL_ATTEMPT_TIMEOUT_MS;
		lineCount = 30;
		rafStub.tick();
		expect(done).toHaveBeenCalledWith(true);
		expect(target.apply).toHaveBeenCalledTimes(1);
	});

	it('取消：停止帧循环，不再尝试也不回调', () => {
		const rafStub = makeRafStub();
		const target = makeTarget(() => null);
		const done = jest.fn();
		const handle = revealWithTimeout(
			{ requestFrame: rafStub.raf, cancelFrame: rafStub.cancel, now: () => 0 },
			target,
			done,
		);
		handle.cancel();
		rafStub.tick();
		rafStub.tick();
		expect(target.apply).not.toHaveBeenCalled();
		expect(done).not.toHaveBeenCalled();
		expect(rafStub.pendingCount()).toBe(0);
	});

	it('行数连续 4 帧稳定且仍不足目标行：走钳制末行定位（clampApply）而非等超时', () => {
		const rafStub = makeRafStub();
		// 行数恒为 3，目标行 10：内容已加载完成但行数不足，应钳制定位而非干等超时
		const apply = jest.fn(() => false);
		const clampApply = jest.fn(() => true);
		const target: RevealAttemptTarget = {
			isReady: () => false,
			lineCount: () => 3,
			apply,
			clampApply,
		};
		const done = jest.fn();
		revealWithTimeout({ requestFrame: rafStub.raf, cancelFrame: rafStub.cancel, now: () => 0 }, target, done);
		// 首帧建立基准，其后连续 4 帧行数不变：第 5 帧触发钳制定位
		rafStub.tick();
		expect(clampApply).not.toHaveBeenCalled();
		for (let i = 0; i < 4; i++) {
			rafStub.tick();
		}
		expect(clampApply).toHaveBeenCalledTimes(1);
		expect(done).toHaveBeenCalledWith(true);
		expect(rafStub.pendingCount()).toBe(0);
	});

	it('行数持续增长（如大文件流式写入）：不触发钳制，继续等待就绪', () => {
		const rafStub = makeRafStub();
		let lineCount = 3;
		const apply = jest.fn(() => true);
		const clampApply = jest.fn(() => true);
		const target: RevealAttemptTarget = {
			isReady: () => lineCount >= 10,
			lineCount: () => lineCount,
			apply,
			clampApply,
		};
		const done = jest.fn();
		revealWithTimeout({ requestFrame: rafStub.raf, cancelFrame: rafStub.cancel, now: () => 0 }, target, done);
		// 每帧行数 +1：持续增长使稳定计数不断重置，直到就绪正常应用
		for (let i = 0; i < 8; i++) {
			rafStub.tick();
			lineCount += 1;
		}
		expect(clampApply).not.toHaveBeenCalled();
		expect(apply).toHaveBeenCalledTimes(1);
		expect(done).toHaveBeenCalledWith(true);
	});

	it('行数稳定但 clampApply 返回 false：不结束，继续帧循环', () => {
		const rafStub = makeRafStub();
		const apply = jest.fn(() => false);
		const clampApply = jest.fn(() => false);
		const target: RevealAttemptTarget = {
			isReady: () => false,
			lineCount: () => 3,
			apply,
			clampApply,
		};
		const done = jest.fn();
		revealWithTimeout({ requestFrame: rafStub.raf, cancelFrame: rafStub.cancel, now: () => 0 }, target, done);
		// 基准帧 + 连续 4 帧稳定：钳制触发但应用失败，循环继续
		for (let i = 0; i < 5; i++) {
			rafStub.tick();
		}
		expect(clampApply).toHaveBeenCalledTimes(1);
		expect(done).not.toHaveBeenCalled();
		expect(rafStub.pendingCount()).toBe(1);
	});

	it('未提供 clampApply 的旧调用方：行数稳定时不触发钳制（兼容缺省）', () => {
		const rafStub = makeRafStub();
		const target = makeTarget(() => null);
		const done = jest.fn();
		revealWithTimeout({ requestFrame: rafStub.raf, cancelFrame: rafStub.cancel, now: () => 0 }, target, done);
		for (let i = 0; i < 6; i++) {
			rafStub.tick();
		}
		expect(target.apply).not.toHaveBeenCalled();
		expect(done).not.toHaveBeenCalled();
		expect(rafStub.pendingCount()).toBe(1);
	});

	it('行数稳定计数在行数变化后重置：重新累计 4 帧才钳制', () => {
		const rafStub = makeRafStub();
		let lineCount = 3;
		const clampApply = jest.fn(() => true);
		const target: RevealAttemptTarget = {
			isReady: () => false,
			lineCount: () => lineCount,
			apply: () => false,
			clampApply,
		};
		const done = jest.fn();
		revealWithTimeout({ requestFrame: rafStub.raf, cancelFrame: rafStub.cancel, now: () => 0 }, target, done);
		// 稳定 3 帧后行数变化：计数重置
		rafStub.tick();
		rafStub.tick();
		rafStub.tick();
		lineCount = 5;
		rafStub.tick();
		expect(clampApply).not.toHaveBeenCalled();
		// 再连续稳定 4 帧才触发钳制
		rafStub.tick();
		rafStub.tick();
		rafStub.tick();
		expect(clampApply).not.toHaveBeenCalled();
		rafStub.tick();
		expect(clampApply).toHaveBeenCalledTimes(1);
		expect(done).toHaveBeenCalledWith(true);
	});
});
