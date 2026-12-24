// info 工具审批交互纯函数测试：键位保护窗口、空闲超时资格与倒计时换算

import {
	APPROVAL_SHORTCUT_ARM_MS,
	isApprovalIdleTimeoutEligible,
	isApprovalShortcutArmed,
	normalizeToolApprovalIdleTimeoutMs,
	remainingApprovalSeconds,
} from '../../../../../../agent-chat/src/utils/toolApprovalInteraction';

describe('toolApprovalInteraction', () => {
	it('挂载后 500ms 内键位未布防，到时后布防', () => {
		const armedAt = 1000 + APPROVAL_SHORTCUT_ARM_MS;
		expect(isApprovalShortcutArmed(armedAt, 1000)).toBe(false);
		expect(isApprovalShortcutArmed(armedAt, armedAt - 1)).toBe(false);
		expect(isApprovalShortcutArmed(armedAt, armedAt)).toBe(true);
	});

	it('归一化空闲超时：非正数/非法值回落关闭', () => {
		expect(normalizeToolApprovalIdleTimeoutMs(undefined)).toBe(0);
		expect(normalizeToolApprovalIdleTimeoutMs(0)).toBe(0);
		expect(normalizeToolApprovalIdleTimeoutMs(-1)).toBe(0);
		expect(normalizeToolApprovalIdleTimeoutMs(Number.NaN)).toBe(0);
		expect(normalizeToolApprovalIdleTimeoutMs(60_000)).toBe(60_000);
		expect(normalizeToolApprovalIdleTimeoutMs(1500.9)).toBe(1500);
	});

	it('关闭超时、高风险工具、恢复态与回写失败不参与自动拒绝', () => {
		expect(isApprovalIdleTimeoutEligible({ toolName: 'write_file', timeoutMs: 0 })).toBe(false);
		expect(isApprovalIdleTimeoutEligible({ toolName: 'run_command', timeoutMs: 60_000 })).toBe(false);
		expect(isApprovalIdleTimeoutEligible({ toolName: 'Bash', timeoutMs: 60_000 })).toBe(false);
		expect(isApprovalIdleTimeoutEligible({ toolName: 'delete_path', timeoutMs: 60_000 })).toBe(false);
		expect(
			isApprovalIdleTimeoutEligible({ toolName: 'write_file', timeoutMs: 60_000, interrupted: true }),
		).toBe(false);
		expect(
			isApprovalIdleTimeoutEligible({ toolName: 'write_file', timeoutMs: 60_000, submitError: '失败' }),
		).toBe(false);
		expect(isApprovalIdleTimeoutEligible({ toolName: 'write_file', timeoutMs: 60_000 })).toBe(true);
		expect(isApprovalIdleTimeoutEligible({ toolName: 'mcp__fs__write', timeoutMs: 60_000 })).toBe(true);
	});

	it('倒计时剩余秒数向上取整且不为负', () => {
		expect(remainingApprovalSeconds(10_000, 8_500)).toBe(2);
		expect(remainingApprovalSeconds(10_000, 9_000)).toBe(1);
		expect(remainingApprovalSeconds(10_000, 10_000)).toBe(0);
		expect(remainingApprovalSeconds(10_000, 12_000)).toBe(0);
	});
});
