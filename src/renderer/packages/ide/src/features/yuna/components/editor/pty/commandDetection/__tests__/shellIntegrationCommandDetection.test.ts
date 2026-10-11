/**
 * 终端 shell integration 集成测试：以真实 headless 缓冲区驱动
 * OSC 适配器 + 能力本体序列入口，覆盖完整命令周期与查询接口。
 */
import { Terminal as HeadlessTerminal } from '@xterm/headless';
import type { Terminal as XTermTerminal } from '@xterm/xterm';
import { createTerminalCommandDetection, type TerminalCommandDetection } from '../commandDetection';
import { attachShellIntegrationOsc } from '../shellIntegrationOsc';

// info 固定走非 Windows 启发式：避免 conpty 轮询的异步时序干扰断言（该路径另有单测覆盖）
jest.mock('../commandDetectionInternals', () => {
	const actual = jest.requireActual('../commandDetectionInternals');
	return { ...actual, isWindowsPlatform: () => false };
});

const NONCE = 'nonce-int-1';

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

/** OSC 633 序列构造（BEL 结尾） */
const osc = (payload: string): string => `\x1b]633;${payload}\x07`;

/** 创建终端、检测能力与 OSC 适配器 */
function setup(): { term: HeadlessTerminal; det: TerminalCommandDetection } {
	const term = new HeadlessTerminal({ cols: 40, rows: 10, allowProposedApi: true });
	const det = createTerminalCommandDetection(term as unknown as XTermTerminal, {
		getCwd: () => 'd:/repo',
	});
	// info 首条序列到达即切通道（等价引擎侧接线）
	let sequenceSeen = false;
	const markSequenceSeen = (): void => {
		if (!sequenceSeen) {
			sequenceSeen = true;
			det.enterShellIntegrationMode();
		}
	};
	attachShellIntegrationOsc(
		term as unknown as XTermTerminal,
		{
			promptStart: () => {
				markSequenceSeen();
				det.promptStart();
			},
			commandStart: (opts?: { ignoreCommandLine?: boolean }) => {
				markSequenceSeen();
				det.commandStart(opts);
			},
			commandExecuted: () => {
				markSequenceSeen();
				det.commandExecuted();
			},
			commandFinished: (code) => {
				markSequenceSeen();
				det.commandFinished(code);
			},
			commandLine: (cmd, trusted) => {
				markSequenceSeen();
				det.setCommandLine(cmd, trusted);
			},
			continuationStart: () => det.continuationStart(),
			continuationEnd: () => det.continuationEnd(),
			rightPromptStart: () => det.rightPromptStart(),
			rightPromptEnd: () => det.rightPromptEnd(),
			setCwd: (cwd, trusted) => {
				markSequenceSeen();
				// info 可信 cwd 才更新（上游 nonce 信任链）
				if (trusted) {
					det.setCwd(cwd);
				}
			},
			continuationPrompt: (v) => det.setContinuationPrompt(v),
			promptType: () => {},
			promptTerminator: (v, lastLine) => {
				markSequenceSeen();
				det.setPromptTerminator(v, lastLine);
			},
			hasRichCommandDetection: (v) => {
				markSequenceSeen();
				det.setHasRichCommandDetection(v);
			},
			isWindowsPty: (v) => {
				markSequenceSeen();
				det.setIsWindowsPty(v);
			},
			task: () => det.setIsCommandStorageDisabled(),
			envJson: () => {},
			envSingleStart: () => {},
			envSingleDelete: () => {},
			envSingleEntry: () => {},
			envSingleEnd: () => {},
			addMark: () => {},
		},
		NONCE,
		process.platform,
	);
	return { term, det };
}

/** 模拟一条 OSC 命令周期：A → 提示符 → B → E → C → 输出 → D → A → B */
async function runOscCommand(term: HeadlessTerminal, command: string, output: string[]): Promise<void> {
	await writeTo(term, `${osc('A')}PS> ${osc('B')}`);
	await writeTo(term, command);
	await writeTo(term, `${osc(`E;${command};${NONCE}`)}${osc('C')}`);
	await writeTo(term, `\r\n${output.join('\r\n')}\r\n`);
	await writeTo(term, `${osc('D;0')}`);
	await tick();
}

describe('shell integration 集成（headless 缓冲区）', () => {
	it('完整命令周期：命令行取 E 上报原文，输出区间提取正确', async () => {
		const { term, det } = setup();
		await writeTo(term, `${osc('P;HasRichCommandDetection=True')}`);
		await runOscCommand(term, 'ls', ['file1', 'file2']);

		expect(det.commands).toHaveLength(1);
		const cmd = det.commands[0];
		expect(cmd.command).toBe('ls');
		expect(cmd.commandLineConfidence).toBe('high');
		expect(cmd.exitCode).toBe(0);
		const output = cmd.getOutput() ?? '';
		expect(output).toContain('file1');
		expect(output).toContain('file2');
		det.dispose();
		term.dispose();
	});

	it('连续两条命令各自独立入库，无重复登记', async () => {
		const { term, det } = setup();
		await writeTo(term, `${osc('P;HasRichCommandDetection=True')}`);
		await runOscCommand(term, 'pwd', ['d:/repo']);
		await runOscCommand(term, 'echo hi', ['hi']);

		expect(det.commands).toHaveLength(2);
		expect(det.commands[0].command).toBe('pwd');
		expect(det.commands[1].command).toBe('echo hi');
		expect(det.getCommandForLine(1)?.command).toBe('pwd');
		expect(det.getCommandForLine(det.commands[1].marker?.line ?? 0)?.command).toBe('echo hi');
		det.dispose();
		term.dispose();
	});

	it('getCommandByIndex：正序索引取已完成命令，越界返回 undefined', async () => {
		const { term, det } = setup();
		await writeTo(term, `${osc('P;HasRichCommandDetection=True')}`);
		await runOscCommand(term, 'pwd', ['d:/repo']);
		await runOscCommand(term, 'echo hi', ['hi']);

		// info 正序索引（最新为末位）与 commands 数组一致；负序号 -1 取最新，供命令级快照使用
		expect(det.getCommandByIndex(0)?.command).toBe('pwd');
		expect(det.getCommandByIndex(1)?.command).toBe('echo hi');
		expect(det.getCommandByIndex(-1)?.command).toBe('echo hi');
		expect(det.getCommandByIndex(2)).toBeUndefined();
		expect(det.getCommandByIndex(-3)).toBeUndefined();
		det.dispose();
		term.dispose();
	});

	it('可信 setCwd 更新 cwd（供快照目录与命令对象 cwd 取用）', async () => {
		const { term, det } = setup();
		await writeTo(term, `${osc('P;HasRichCommandDetection=True')}`);
		await writeTo(term, `${osc('P;Cwd=d:/repo')}`);
		await runOscCommand(term, 'pwd', ['d:/repo']);

		expect(det.commands[0].cwd).toBe('d:/repo');
		det.dispose();
		term.dispose();
	});

	it('E 上报的转义命令行（含分号与换行）完整还原', async () => {
		const { term, det } = setup();
		await writeTo(term, `${osc('P;HasRichCommandDetection=True')}`);
		await writeTo(term, `${osc('A')}PS> ${osc('B')}`);
		await writeTo(term, 'git log');
		await writeTo(term, `${osc('E;git log --oneline \\x3b echo done;${NONCE}'.replace('${NONCE}', NONCE))}${osc('C')}`);
		await writeTo(term, '\r\nabc\r\n');
		await writeTo(term, `${osc('D;0')}`);

		expect(det.commands).toHaveLength(1);
		expect(det.commands[0].command).toBe('git log --oneline ; echo done');
		det.dispose();
		term.dispose();
	});

	it('未执行命令（空回车）：D 无退出码入库空命令（上游 1:1 行为）', async () => {
		const { term, det } = setup();
		await writeTo(term, `${osc('P;HasRichCommandDetection=True')}`);
		await writeTo(term, `${osc('A')}PS> ${osc('B')}`);
		await writeTo(term, `${osc('D')}`);
		await writeTo(term, `${osc('A')}PS> ${osc('B')}`);
		await runOscCommand(term, 'dir', ['a.txt']);

		// info 上游语义：promoteToFullCommand 将 command===undefined 置 ''（空回车产生空命令行条目）
		expect(det.commands).toHaveLength(2);
		expect(det.commands[0].command).toBe('');
		expect(det.commands[0].exitCode).toBeUndefined();
		expect(det.commands[1].command).toBe('dir');
		det.dispose();
		term.dispose();
	});

	it('命令失败退出码透传', async () => {
		const { term, det } = setup();
		await writeTo(term, `${osc('P;HasRichCommandDetection=True')}`);
		await writeTo(term, `${osc('A')}PS> ${osc('B')}`);
		await writeTo(term, 'boom');
		await writeTo(term, `${osc(`E;boom;${NONCE}`)}${osc('C')}`);
		await writeTo(term, '\r\nerr\r\n');
		await writeTo(term, `${osc('D;127')}`);

		expect(det.commands[0].exitCode).toBe(127);
		det.dispose();
		term.dispose();
	});

	it('可信 cwd 上报更新命令归属目录', async () => {
		const { term, det } = setup();
		await writeTo(term, `${osc('P;HasRichCommandDetection=True')}${osc('P;Cwd=d:/other;${NONCE}'.replace('${NONCE}', NONCE))}`);
		await runOscCommand(term, 'pwd', ['d:/other']);

		// info Windows 平台 sanitizeCwd 大写盘符（上游 #9448）
		expect(det.commands[0].cwd).toBe(process.platform === 'win32' ? 'D:/other' : 'd:/other');
		det.dispose();
		term.dispose();
	});
});
