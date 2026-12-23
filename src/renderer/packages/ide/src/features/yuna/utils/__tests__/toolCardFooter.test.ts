/** 工具卡执行结果 footer 纯格式化测试。 */

import { defaultT } from '../../../../../../agent-chat/src/i18n';
import {
	buildToolCardFooter,
	formatToolDurationMs,
	isShellCommandTool,
} from '../../../../../../agent-chat/src/utils/toolCardFooter';

describe('formatToolDurationMs', () => {
	it('按量级输出人类可读时长', () => {
		expect(formatToolDurationMs(0)).toBe('0ms');
		expect(formatToolDurationMs(250)).toBe('250ms');
		expect(formatToolDurationMs(1500)).toBe('1.5s');
		expect(formatToolDurationMs(65_000)).toBe('1m5s');
		expect(formatToolDurationMs(3_600_000)).toBe('1h');
		expect(formatToolDurationMs(3_900_000)).toBe('1h5m');
	});

	it('无效或负时长返回 undefined', () => {
		expect(formatToolDurationMs(undefined)).toBeUndefined();
		expect(formatToolDurationMs(-1)).toBeUndefined();
		expect(formatToolDurationMs(Number.NaN)).toBeUndefined();
	});
});

describe('buildToolCardFooter', () => {
	it('无任何字段时返回 null（不产生空 footer）', () => {
		expect(buildToolCardFooter({}, defaultT)).toBeNull();
		expect(buildToolCardFooter({ timedOut: false }, defaultT)).toBeNull();
	});

	it('合法 exitCode=0 展示成功状态与退出码', () => {
		const plan = buildToolCardFooter({ exitCode: 0 }, defaultT);
		expect(plan).toEqual({
			tone: 'success',
			statusLabel: '成功',
			exitCodeLabel: '退出码 0',
		});
	});

	it('非零退出码叠加耗时与超时标记', () => {
		const plan = buildToolCardFooter(
			{ exitCode: 1, durationMs: 1500, timedOut: true },
			defaultT,
		);
		expect(plan).toEqual({
			tone: 'timedOut',
			statusLabel: '失败',
			durationLabel: '耗时 1.5s',
			exitCodeLabel: '退出码 1',
			timedOutLabel: '超时',
		});
	});

	it('仅有耗时字段时输出 muted 色调且无状态', () => {
		const plan = buildToolCardFooter({ durationMs: 800 }, defaultT);
		expect(plan).toEqual({ tone: 'muted', durationLabel: '耗时 800ms' });
	});

	it('仅超时字段时状态即为超时', () => {
		const plan = buildToolCardFooter({ timedOut: true }, defaultT);
		expect(plan).toEqual({ tone: 'timedOut', statusLabel: '超时' });
	});
});

describe('isShellCommandTool', () => {
	it('识别 bash/shell 类命令工具', () => {
		expect(isShellCommandTool('Bash')).toBe(true);
		expect(isShellCommandTool('shell')).toBe(true);
		expect(isShellCommandTool('execute_command')).toBe(true);
		expect(isShellCommandTool('run_command')).toBe(true);
		expect(isShellCommandTool('terminal')).toBe(true);
		expect(isShellCommandTool('read_file')).toBe(false);
	});
});
