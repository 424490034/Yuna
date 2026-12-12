/**
 * 后台自起意图判定单测：`&`/`nohup`/`setsid` 识别、引号与重定向排除、可追踪性判定。
 */
import { detectShellBackgroundIntent, isObserveOnlyBackground } from '../shellBackgroundJobCore';

describe('detectShellBackgroundIntent', () => {
	it('普通前台命令无后台意图', () => {
		const intent = detectShellBackgroundIntent('ls -la');
		expect(intent.isBackground).toBe(false);
		expect(intent.mechanism).toBeNull();
		expect(intent.trackableOnPosix).toBe(false);
		expect(intent.trackableOnWindows).toBe(false);
	});

	it('尾随 & 识别为后台且 POSIX 可按组追踪', () => {
		const intent = detectShellBackgroundIntent('sleep 100 &');
		expect(intent.isBackground).toBe(true);
		expect(intent.mechanism).toBe('amp');
		expect(intent.escapesProcessGroup).toBe(false);
		expect(intent.trackableOnPosix).toBe(true);
	});

	it('nohup ... & 识别为 nohup 机制且可追踪', () => {
		const intent = detectShellBackgroundIntent('nohup node server.js &');
		expect(intent.isBackground).toBe(true);
		expect(intent.mechanism).toBe('nohup');
		expect(intent.trackableOnPosix).toBe(true);
	});

	it('setsid 脱离进程组不可按组追踪', () => {
		const intent = detectShellBackgroundIntent('setsid sleep 100 &');
		expect(intent.isBackground).toBe(true);
		expect(intent.mechanism).toBe('setsid');
		expect(intent.escapesProcessGroup).toBe(true);
		expect(intent.trackableOnPosix).toBe(false);
	});

	it('setsid -f 分叉形态即使无 & 也算后台', () => {
		const intent = detectShellBackgroundIntent('setsid -f node server.js');
		expect(intent.isBackground).toBe(true);
		expect(intent.mechanism).toBe('setsid');
		expect(intent.trackableOnPosix).toBe(false);
	});

	it('绝对路径的可执行名同样识别', () => {
		const intent = detectShellBackgroundIntent('/usr/bin/nohup sleep 1 &');
		expect(intent.mechanism).toBe('nohup');
		expect(intent.trackableOnPosix).toBe(true);
	});

	it('nohup 无 & 为前台执行，不算后台', () => {
		const intent = detectShellBackgroundIntent('nohup sleep 5');
		expect(intent.isBackground).toBe(false);
		expect(intent.mechanism).toBeNull();
	});

	it('逻辑与 && 不算后台', () => {
		const intent = detectShellBackgroundIntent('echo a && echo b');
		expect(intent.isBackground).toBe(false);
	});

	it('描述符复制 2>&1 后的 & 不算后台', () => {
		const intent = detectShellBackgroundIntent('cmd 2>&1');
		expect(intent.isBackground).toBe(false);
	});

	it('重定向 2>&1 后尾随 & 仍识别为后台', () => {
		const intent = detectShellBackgroundIntent('cmd 2>&1 &');
		expect(intent.isBackground).toBe(true);
		expect(intent.mechanism).toBe('amp');
	});

	it('引号内的 & 与 setsid 不算后台机制', () => {
		expect(detectShellBackgroundIntent('echo "a & b"').isBackground).toBe(false);
		expect(detectShellBackgroundIntent("echo 'setsid foo'").isBackground).toBe(false);
	});

	it('合并重定向 &> 不算后台', () => {
		const intent = detectShellBackgroundIntent('cmd &> out.log');
		expect(intent.isBackground).toBe(false);
	});
});

describe('isObserveOnlyBackground', () => {
	it('POSIX 后台命令按仅观察处理', () => {
		const intent = detectShellBackgroundIntent('sleep 100 &');
		expect(isObserveOnlyBackground(intent, 'linux')).toBe(true);
	});

	it('POSIX 前台命令不按仅观察处理', () => {
		const intent = detectShellBackgroundIntent('ls -la');
		expect(isObserveOnlyBackground(intent, 'linux')).toBe(false);
	});

	it('Windows 下 & 是命令分隔/调用运算符，不按仅观察处理', () => {
		const intent = detectShellBackgroundIntent('& npm run dev');
		expect(intent.isBackground).toBe(true);
		expect(isObserveOnlyBackground(intent, 'win32')).toBe(false);
	});
});
