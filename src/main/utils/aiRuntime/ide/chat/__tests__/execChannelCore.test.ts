/**
 * execChannelCore 单测 — 执行通道判定与命令截止时间契约。
 *
 * 覆盖：pty 优先于后台化；未声明走前台；超时缺省 / 0 表示无截止时间 /
 * 全局上限封顶 / 上下界钳制 / 区间内原值生效 / 非法值回落；钳制回显措辞。
 */

import {
	COMMAND_TIMEOUT_DEFAULT_SEC,
	COMMAND_TIMEOUT_MAX_SEC,
	COMMAND_TIMEOUT_MIN_SEC,
	describeChannelConflict,
	formatTimeoutClampNotice,
	resolveCommandTimeoutSec,
	resolveExecChannel,
} from '../execChannelCore';

describe('resolveExecChannel', () => {
	it('pty 优先于后台化', () => {
		expect(resolveExecChannel({ pty: true, async: true })).toBe('pty');
	});

	it('后台化请求走后台通道', () => {
		expect(resolveExecChannel({ async: true })).toBe('background');
	});

	it('未声明时走前台通道', () => {
		expect(resolveExecChannel({})).toBe('foreground');
		expect(resolveExecChannel({ pty: false, async: false })).toBe('foreground');
	});
});

describe('resolveCommandTimeoutSec', () => {
	it('缺省为 300 秒', () => {
		expect(resolveCommandTimeoutSec()).toEqual({
			deadlineSec: COMMAND_TIMEOUT_DEFAULT_SEC,
			clamped: false,
			requestedSec: null,
			limit: '',
		});
	});

	it('0 表示不设截止时间', () => {
		expect(resolveCommandTimeoutSec(0).deadlineSec).toBeNull();
	});

	it('低于下限时钳制到下界', () => {
		const res = resolveCommandTimeoutSec(0.2);
		expect(res.deadlineSec).toBe(COMMAND_TIMEOUT_MIN_SEC);
		expect(res.clamped).toBe(true);
		expect(res.requestedSec).toBe(0.2);
	});

	it('高于上限时钳制到上界', () => {
		const res = resolveCommandTimeoutSec(7200);
		expect(res.deadlineSec).toBe(COMMAND_TIMEOUT_MAX_SEC);
		expect(res.clamped).toBe(true);
	});

	it('全局上限先封顶再套上下界', () => {
		const res = resolveCommandTimeoutSec(600, 120);
		expect(res.deadlineSec).toBe(120);
		expect(res.clamped).toBe(true);
	});

	it('全局上限非正数表示无全局上限', () => {
		expect(resolveCommandTimeoutSec(600, 0).deadlineSec).toBe(600);
	});

	it('区间内原值生效', () => {
		expect(resolveCommandTimeoutSec(45)).toEqual({
			deadlineSec: 45,
			clamped: false,
			requestedSec: 45,
			limit: 'allowed range 1-3600s',
		});
	});

	it('非法值回落缺省', () => {
		expect(resolveCommandTimeoutSec(Number.NaN).deadlineSec).toBe(COMMAND_TIMEOUT_DEFAULT_SEC);
	});

	it('钳制回显含请求值/生效值/区间', () => {
		const notice = formatTimeoutClampNotice(resolveCommandTimeoutSec(0.2));
		expect(notice).toContain('0.2s');
		expect(notice).toContain(`${COMMAND_TIMEOUT_MIN_SEC}s`);
		expect(notice).toContain(`${COMMAND_TIMEOUT_MAX_SEC}s`);
	});

	it('被全局上限封顶时回显说明全局上限而非区间', () => {
		const notice = formatTimeoutClampNotice(resolveCommandTimeoutSec(600, 120));
		expect(notice).toContain('120s');
		expect(notice).toContain('global tools.maxTimeout ceiling 120s');
	});

	it('未钳制时无回显', () => {
		expect(formatTimeoutClampNotice(resolveCommandTimeoutSec(45))).toBe('');
	});
});

describe('describeChannelConflict', () => {
	it('pty 与 async 同时指定时给出冲突说明', () => {
		expect(describeChannelConflict({ pty: true, async: true })).toContain('cannot be combined');
	});

	it('单独指定 pty 或 async 时无冲突', () => {
		expect(describeChannelConflict({ pty: true })).toBeNull();
		expect(describeChannelConflict({ async: true })).toBeNull();
		expect(describeChannelConflict({})).toBeNull();
	});
});
