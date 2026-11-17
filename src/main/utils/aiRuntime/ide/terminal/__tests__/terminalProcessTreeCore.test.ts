/**
 * terminalProcessTreeCore 测试 — 分平台进程树终止策略。
 *
 * Windows 用 taskkill 的 /T 终止整棵进程树（ConPTY 作业句柄等价能力），
 * POSIX 走进程组信号，不构造 taskkill 参数。
 */

import {
	buildWindowsTreeKillArgs,
	shouldForceTreeKill,
} from '../terminalProcessTreeCore';

describe('shouldForceTreeKill 平台判定', () => {
	it('仅 Windows 启用进程树强杀', () => {
		expect(shouldForceTreeKill('win32')).toBe(true);
		expect(shouldForceTreeKill('linux')).toBe(false);
		expect(shouldForceTreeKill('darwin')).toBe(false);
	});
});

describe('buildWindowsTreeKillArgs taskkill 参数', () => {
	it('按 pid 终止整棵进程树并强制结束', () => {
		expect(buildWindowsTreeKillArgs(4321)).toEqual(['/pid', '4321', '/T', '/F']);
	});
});
