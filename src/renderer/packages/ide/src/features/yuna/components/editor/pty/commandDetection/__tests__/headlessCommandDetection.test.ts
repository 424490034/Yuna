/**
 * 终端命令检测集成测试：以真实 headless 缓冲区驱动命令检测能力。
 * 覆盖「提示符 → 命令输入 → 回车执行 → 下一条提示符完结」全链路与输出提取。
 */
import { Terminal as HeadlessTerminal } from '@xterm/headless';
import type { Terminal as XTermTerminal } from '@xterm/xterm';
import { createTerminalCommandDetection, type TerminalCommandDetection } from '../commandDetection';

// info 固定走非 Windows 启发式：避免 conpty 轮询的异步时序干扰断言（该路径另有单测覆盖）
jest.mock('../commandDetectionInternals', () => {
	const actual = jest.requireActual('../commandDetectionInternals');
	return { ...actual, isWindowsPlatform: () => false };
});

/** 等待缓冲写入解析完成 */
function writeTo(term: HeadlessTerminal, data: string): Promise<void> {
	return new Promise<void>((resolve) => {
		term.write(data, () => resolve());
	});
}

/** 让排队的事件回调先执行 */
function tick(): Promise<void> {
	return new Promise<void>((resolve) => setTimeout(resolve, 0));
}

/** 创建终端与检测能力 */
function setup(): { term: HeadlessTerminal; det: TerminalCommandDetection } {
	// info registerCsiHandler 属 proposed API，真实终端实例同样开启该选项（terminalXtermFactory）
	const term = new HeadlessTerminal({ cols: 40, rows: 10, allowProposedApi: true });
	const det = createTerminalCommandDetection(term as unknown as XTermTerminal, {
		getCwd: () => 'd:/repo',
	});
	return { term, det };
}

/** 模拟一条命令：提示符 → 输入回显 → 回车 → 输出 → 下一条提示符 */
async function runCommand(term: HeadlessTerminal, command: string, output: string[]): Promise<void> {
	term.input(command);
	await writeTo(term, command);
	term.input('\r');
	await writeTo(term, `\r\n${output.join('\r\n')}\r\n`);
	await writeTo(term, '$ ');
	await tick();
}

describe('终端命令检测（真实 headless 缓冲区）', () => {
	it('识别一条命令并在下一条提示符处完结，输出按执行行区间提取', async () => {
		const { term, det } = setup();
		await writeTo(term, '$ ');
		await tick();
		await runCommand(term, 'ls', ['file1', 'file2']);

		expect(det.commands).toHaveLength(1);
		const cmd = det.commands[0];
		expect(cmd.command).toContain('ls');
		const output = cmd.getOutput() ?? '';
		expect(output).toContain('file1');
		expect(output).toContain('file2');
		det.dispose();
		term.dispose();
	});

	it('按选区起始行定位所属命令快照', async () => {
		const { term, det } = setup();
		await writeTo(term, '$ ');
		await tick();
		await runCommand(term, 'pwd', ['d:/repo']);

		// info 输出行位于命令起始行之后，应归属同一条命令
		const snapshot = det.getSnapshotForLine(1);
		expect(snapshot?.command).toContain('pwd');
		expect(snapshot?.output).toContain('d:/repo');
		expect(snapshot?.cwd).toBe('d:/repo');
		det.dispose();
		term.dispose();
	});

	it('连续两条命令各自独立入库', async () => {
		const { term, det } = setup();
		await writeTo(term, '$ ');
		await tick();
		await runCommand(term, 'ls', ['a']);
		await runCommand(term, 'pwd', ['d:/repo']);

		expect(det.commands).toHaveLength(2);
		expect(det.commands[0].command).toContain('ls');
		expect(det.commands[1].command).toContain('pwd');
		det.dispose();
		term.dispose();
	});

	it('清屏序列（CSI J 2）移除视口内已完结命令', async () => {
		const { term, det } = setup();
		await writeTo(term, '$ ');
		await tick();
		await runCommand(term, 'ls', ['a']);
		expect(det.commands).toHaveLength(1);

		// info 清屏后光标回到顶部，视口内命令应被移除
		await writeTo(term, '\x1b[2J');
		await tick();
		expect(det.commands).toHaveLength(0);
		det.dispose();
		term.dispose();
	});
});
