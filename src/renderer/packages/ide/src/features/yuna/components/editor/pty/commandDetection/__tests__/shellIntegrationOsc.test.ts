/**
 * shellIntegrationOsc 单测：上游 ShellIntegrationAddon 1:1 路由（633/133/1337/7/9;9）、
 * nonce 校验、状态提升与 seenSequences；另以 headless 真实序列流做冒烟。
 */
import { Terminal as HeadlessTerminal } from '@xterm/headless';
import type { Terminal as XTermTerminal } from '@xterm/xterm';
import { attachShellIntegrationOsc, ShellIntegrationStatus, type OscSink } from '../shellIntegrationOsc';

const NONCE = 'nonce-abc123';

/** 记录型 sink：逐次记录调用 */
function createRecordingSink(): OscSink & { calls: { method: string; args: unknown[] }[] } {
	const calls: { method: string; args: unknown[] }[] = [];
	const record = (method: string) => (...args: unknown[]) => {
		calls.push({ method, args });
	};
	return {
		calls,
		promptStart: record('promptStart'),
		commandStart: record('commandStart'),
		commandExecuted: record('commandExecuted'),
		commandFinished: record('commandFinished'),
		commandLine: record('commandLine'),
		continuationStart: record('continuationStart'),
		continuationEnd: record('continuationEnd'),
		rightPromptStart: record('rightPromptStart'),
		rightPromptEnd: record('rightPromptEnd'),
		setCwd: record('setCwd'),
		continuationPrompt: record('continuationPrompt'),
		promptType: record('promptType'),
		promptTerminator: record('promptTerminator'),
		isWindowsPty: record('isWindowsPty'),
		hasRichCommandDetection: record('hasRichCommandDetection'),
		task: record('task'),
		envJson: record('envJson'),
		envSingleStart: record('envSingleStart'),
		envSingleDelete: record('envSingleDelete'),
		envSingleEntry: record('envSingleEntry'),
		envSingleEnd: record('envSingleEnd'),
		addMark: record('addMark'),
	};
}

/** 捕获全部注册回调的 mock 终端 */
function createMockTerminal(): {
	term: XTermTerminal;
	handler: (id: number, data: string) => boolean | Promise<boolean> | undefined;
	disposables: { dispose(): void }[];
} {
	const handlers = new Map<number, (data: string) => boolean | Promise<boolean>>();
	const disposables: { dispose(): void }[] = [];
	const term = {
		parser: {
			registerOscHandler: (id: number, cb: (data: string) => boolean | Promise<boolean>) => {
				handlers.set(id, cb);
				const d = { dispose: (): void => void handlers.delete(id) };
				disposables.push(d);
				return d;
			},
		},
	} as unknown as XTermTerminal;
	const handler = (id: number, data: string): boolean | Promise<boolean> | undefined => handlers.get(id)?.(data);
	return { term, handler, disposables };
}

/** OSC 633 序列构造（BEL 结尾） */
const osc = (payload: string): string => `\x1b]633;${payload}\x07`;

describe('OSC 633 适配器路由', () => {
	it('A/B/C/D/E/F/G/H/I 生命周期路由正确', () => {
		const { term, handler } = createMockTerminal();
		const sink = createRecordingSink();
		attachShellIntegrationOsc(term, sink, NONCE, process.platform);

		expect(handler(633, 'A')).toBe(true);
		expect(handler(633, 'B')).toBe(true);
		expect(handler(633, 'C')).toBe(true);
		expect(handler(633, 'D;0')).toBe(true);
		expect(handler(633, 'D;127')).toBe(true);
		expect(handler(633, 'D')).toBe(true);
		expect(handler(633, 'E;ls;n1')).toBe(true);
		expect(handler(633, 'F')).toBe(true);
		expect(handler(633, 'G')).toBe(true);
		expect(handler(633, 'H')).toBe(true);
		expect(handler(633, 'I')).toBe(true);
		const methods = sink.calls.map((c) => c.method);
		expect(methods).toEqual([
			'promptStart',
			'commandStart',
			'commandExecuted',
			'commandFinished',
			'commandFinished',
			'commandFinished',
			'commandLine',
			'continuationStart',
			'continuationEnd',
			'rightPromptStart',
			'rightPromptEnd',
		]);
		expect(sink.calls[3].args).toEqual([0]);
		expect(sink.calls[4].args).toEqual([127]);
		expect(sink.calls[5].args).toEqual([undefined]);
	});

	it('E 命令行：nonce 匹配 trusted，转义还原；D 空串退出码 NaN 透传', () => {
		const { term, handler } = createMockTerminal();
		const sink = createRecordingSink();
		attachShellIntegrationOsc(term, sink, NONCE, process.platform);

		handler(633, `E;git commit -m \\x22fix\\x3bok\\x22;${NONCE}`);
		handler(633, 'E;ls;other-nonce');
		handler(633, 'E;pwd');
		handler(633, 'D;');

		expect(sink.calls[0]).toEqual({ method: 'commandLine', args: ['git commit -m "fix;ok"', true] });
		expect(sink.calls[1]).toEqual({ method: 'commandLine', args: ['ls', false] });
		expect(sink.calls[2]).toEqual({ method: 'commandLine', args: ['pwd', false] });
		// info 空退出码 parseInt → NaN（上游同语义），调用方按非数值处理
		expect(sink.calls[3].args).toEqual([Number.NaN]);
	});

	it('P;Cwd=：sanitize 后路由，nonce 匹配可信；P 属性全分支', () => {
		const { term, handler } = createMockTerminal();
		const sink = createRecordingSink();
		attachShellIntegrationOsc(term, sink, NONCE, process.platform);

		handler(633, `P;Cwd="C:\\repo\\sub";${NONCE}`);
		handler(633, 'P;Cwd=/home/me;bad-nonce');
		handler(633, 'P;HasRichCommandDetection=True');
		handler(633, 'P;IsWindows=True');
		handler(633, 'P;IsWindows=False');
		handler(633, 'P;ContinuationPrompt=..');
		handler(633, 'P;PromptType=starship');
		handler(633, 'P;Task=1');
		handler(633, 'P;Prompt=me@host \\x3b ❯');
		handler(633, 'P;UnknownProp=1');
		handler(633, 'P;NoValue');

		// info 引号包裹的 cwd 剥壳（sanitizeCwd）；Windows 平台盘符大写（posix 原样保留）
		const expectedCwd = 'C:\\repo\\sub';
		expect(sink.calls[0]).toEqual({ method: 'setCwd', args: [expectedCwd, true] });
		expect(sink.calls[1]).toEqual({ method: 'setCwd', args: ['/home/me', false] });
		expect(sink.calls[2]).toEqual({ method: 'hasRichCommandDetection', args: [true] });
		expect(sink.calls[3]).toEqual({ method: 'isWindowsPty', args: [true] });
		expect(sink.calls[4]).toEqual({ method: 'isWindowsPty', args: [false] });
		expect(sink.calls[5]).toEqual({ method: 'continuationPrompt', args: ['..'] });
		expect(sink.calls[6]).toEqual({ method: 'promptType', args: ['starship'] });
		expect(sink.calls[7].method).toBe('task');
		expect(sink.calls[8].method).toBe('promptTerminator');
		expect(sink.calls[8].args[0]).toBe(' ❯');
		// info 未知属性与无值属性不产生 sink 调用
		expect(sink.calls.filter((c) => c.method === 'promptType')).toHaveLength(1);
	});

	it('EnvJson / EnvSingle* 五分支路由（nonce 校验）', () => {
		const { term, handler } = createMockTerminal();
		const sink = createRecordingSink();
		attachShellIntegrationOsc(term, sink, NONCE, process.platform);

		const envJson = `{"PATH":"\\x2fusr\\x2fbin"}`;
		handler(633, `EnvJson;${envJson};${NONCE}`);
		handler(633, 'EnvSingleStart;1;bad');
		handler(633, `EnvSingleEntry;FOO;bar;${NONCE}`);
		handler(633, `EnvSingleDelete;FOO;bar;${NONCE}`);
		handler(633, `EnvSingleEnd;${NONCE}`);
		handler(633, 'EnvJson;not-json;bad');

		expect(sink.calls[0]).toEqual({ method: 'envJson', args: [{ PATH: '/usr/bin' }, true] });
		expect(sink.calls[1]).toEqual({ method: 'envSingleStart', args: [true, false] });
		expect(sink.calls[2]).toEqual({ method: 'envSingleEntry', args: ['FOO', 'bar', true] });
		expect(sink.calls[3]).toEqual({ method: 'envSingleDelete', args: ['FOO', 'bar', true] });
		expect(sink.calls[4]).toEqual({ method: 'envSingleEnd', args: [true] });
		// info 非法 JSON 静默忽略
		expect(sink.calls.filter((c) => c.method === 'envJson')).toHaveLength(1);
	});

	it('SetMark：Id/Hidden 解析', () => {
		const { term, handler } = createMockTerminal();
		const sink = createRecordingSink();
		attachShellIntegrationOsc(term, sink, NONCE, process.platform);

		handler(633, 'SetMark;Id=my-mark;Hidden');
		handler(633, 'SetMark');
		expect(sink.calls[0]).toEqual({ method: 'addMark', args: [{ id: 'my-mark', hidden: true }] });
		expect(sink.calls[1]).toEqual({ method: 'addMark', args: [{ id: undefined, hidden: false }] });
	});

	it('未识别子序列返回 false 交回 xterm 默认处理', () => {
		const { term, handler } = createMockTerminal();
		const sink = createRecordingSink();
		attachShellIntegrationOsc(term, sink, NONCE, process.platform);

		expect(handler(633, 'Zzz')).toBe(false);
		expect(handler(633, 'SetMarkExt')).toBe(false);
		expect(sink.calls).toHaveLength(0);
	});
});

describe('OSC 133（FinalTerm）通道与状态提升', () => {
	it('133;A/B/C/D 路由且 B 携带 ignoreCommandLine；状态 Off → FinalTerm', () => {
		const { term, handler } = createMockTerminal();
		const sink = createRecordingSink();
		const addon = attachShellIntegrationOsc(term, sink, NONCE, process.platform);

		expect(addon.status).toBe(ShellIntegrationStatus.Off);
		const statusEvents: ShellIntegrationStatus[] = [];
		addon.onDidChangeStatus((s: ShellIntegrationStatus) => statusEvents.push(s));


		expect(handler(133, 'A')).toBe(true);
		expect(handler(133, 'B')).toBe(true);
		expect(handler(133, 'C')).toBe(true);
		expect(handler(133, 'D;3')).toBe(true);
		expect(handler(133, 'Zzz')).toBe(false);

		expect(sink.calls[0].method).toBe('promptStart');
		expect(sink.calls[1]).toEqual({ method: 'commandStart', args: [{ ignoreCommandLine: true }] });
		expect(sink.calls[2].method).toBe('commandExecuted');
		expect(sink.calls[3]).toEqual({ method: 'commandFinished', args: [3] });
		expect(addon.status).toBe(ShellIntegrationStatus.FinalTerm);
		expect(statusEvents).toEqual([ShellIntegrationStatus.FinalTerm]);
		addon.dispose();
	});

	it('633 到达即提升为 VSCode 状态并压过 FinalTerm', () => {
		const { term, handler } = createMockTerminal();
		const sink = createRecordingSink();
		const addon = attachShellIntegrationOsc(term, sink, NONCE, process.platform);
		const statusEvents: ShellIntegrationStatus[] = [];
		addon.onDidChangeStatus((s: ShellIntegrationStatus) => statusEvents.push(s));

		handler(133, 'A');
		handler(633, 'A');
		expect(addon.status).toBe(ShellIntegrationStatus.VSCode);
		expect(statusEvents).toEqual([ShellIntegrationStatus.FinalTerm, ShellIntegrationStatus.VSCode]);
		addon.dispose();
	});
});

describe('OSC 1337 / 7 / 9;9 通道', () => {
	it('1337：SetMark 标记 + CurrentDir 不可信 cwd（走 sanitize）', () => {
		const { term, handler } = createMockTerminal();
		const sink = createRecordingSink();
		const addon = attachShellIntegrationOsc(term, sink, NONCE, process.platform);

		expect(handler(1337, 'SetMark')).toBe(true);
		// info 引号包裹的 cwd 经 sanitizeCwd 剥壳（iTerm 无 nonce，恒不可信）
		expect(handler(1337, 'CurrentDir="d:\\repo"')).toBe(true);
		// info 上游语义：带 = 但非 CurrentDir 的未知键返回 false
		expect(handler(1337, 'Unknown=1')).toBe(false);
		expect(sink.calls[0].method).toBe('addMark');
		const expectedQuoted = process.platform === 'win32' ? 'D:\\repo' : 'd:\\repo';
		expect(sink.calls[1]).toEqual({ method: 'setCwd', args: [expectedQuoted, false] });
		// info seenSequences 键 = `${id};${首个分号前整段}`（上游 data.split(';') 语义）
		expect(addon.seenSequences.has('1337;SetMark')).toBe(true);
		addon.dispose();
	});

	it('OSC 7：file:// 协议 cwd 不可信（走 sanitize）；非 file 协议不路由', () => {
		const { term, handler } = createMockTerminal();
		const sink = createRecordingSink();
		const addon = attachShellIntegrationOsc(term, sink, NONCE, process.platform);

		expect(handler(7, 'file:///home/me/work')).toBe(true);
		expect(sink.calls[0]).toEqual({ method: 'setCwd', args: ['/home/me/work', false] });
		// info sanitize 生效：引号包裹剥壳 + win32 盘符大写（file:// 正则要求路径含 /）
		expect(handler(7, 'file://d:/repo')).toBe(true);
		expect(sink.calls[1]).toEqual({ method: 'setCwd', args: [process.platform === 'win32' ? 'D:/repo' : 'd:/repo', false] });
		expect(handler(7, 'http://x/')).toBe(false);
		expect(sink.calls).toHaveLength(2);
		expect(addon.seenSequences.has('7;file:///home/me/work')).toBe(true);
		addon.dispose();
	});

	it('OSC 9;9：ConEmu 友好 cwd 不可信（走 sanitize）；其余 9;x 不路由', () => {
		const { term, handler } = createMockTerminal();
		const sink = createRecordingSink();
		const addon = attachShellIntegrationOsc(term, sink, NONCE, process.platform);

		expect(handler(9, '9;C:\\repo')).toBe(true);
		// info sanitizeCwd 仅在 win32 做盘符大写；大写盘符输入两侧结果一致
		expect(sink.calls[0]).toEqual({ method: 'setCwd', args: ['C:\\repo', false] });
		// info sanitize 生效：引号包裹剥壳 + win32 盘符大写
		expect(handler(9, '9;"d:\\repo"')).toBe(true);
		expect(sink.calls[1]).toEqual({ method: 'setCwd', args: [process.platform === 'win32' ? 'D:\\repo' : 'd:\\repo', false] });
		expect(handler(9, '4;notif')).toBe(false);
		expect(addon.seenSequences.has('9;9')).toBe(true);
		addon.dispose();
	});

	it('dispose 后 handler 移除，序列不再路由', () => {
		const { term, handler } = createMockTerminal();
		const sink = createRecordingSink();
		const addon = attachShellIntegrationOsc(term, sink, NONCE, process.platform);
		addon.dispose();
		expect(handler(633, 'A')).toBeUndefined();
		expect(handler(133, 'A')).toBeUndefined();
	});
});

describe('OSC handler 异常隔离', () => {
	it('单条序列处理抛错被隔离：不向 xterm 抛出、返回 false，后续序列仍正常路由', () => {
		const { term, handler } = createMockTerminal();
		const sink = createRecordingSink();
		// cwd 上报路径恒抛错，模拟坏序列导致的处理异常
		sink.setCwd = () => {
			throw new Error('boom');
		};
		// 隔离时的告警日志在测试中静音，并单独断言其确实发出
		const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
		try {
			attachShellIntegrationOsc(term, sink, NONCE, process.platform);

			// 异常被隔离：不再穿透 xterm parser（旧实现会中断整条 write 管线致终端白屏）
			expect(() => handler(633, `P;Cwd=d:/repo;${NONCE}`)).not.toThrow();
			// 返回 false：交回 xterm 默认处理，不视为已处理
			expect(handler(633, `P;Cwd=d:/repo;${NONCE}`)).toBe(false);
			// 告警信号可观测（含固定前缀，便于线上定位）
			expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('[shell-integration-osc]'), expect.anything());

			// 后续正常序列仍进入路由，证明异常未破坏适配器
			expect(handler(633, 'A')).toBe(true);
			expect(sink.calls).toContainEqual({ method: 'promptStart', args: [] });
		} finally {
			errorSpy.mockRestore();
		}
	});
});

describe('headless 真实序列流冒烟', () => {
	it('写入完整命令周期序列，sink 收到全部事件', async () => {
		const term = new HeadlessTerminal({ cols: 40, rows: 10, allowProposedApi: true });
		const sink = createRecordingSink();
		attachShellIntegrationOsc(term as unknown as XTermTerminal, sink, NONCE, process.platform);

		const write = (data: string) => new Promise<void>((resolve) => term.write(data, () => resolve()));
		await write(`${osc('P;HasRichCommandDetection=True')}${osc('A')}PS> ${osc('B')}`);
		await write(`${osc(`E;ls;${NONCE}`)}${osc('C')}`);
		await write(`file1\r\nfile2\r\n${osc('D;0')}${osc('A')}PS> ${osc('B')}`);

		const methods = sink.calls.map((c) => c.method);
		expect(methods).toContain('hasRichCommandDetection');
		expect(methods).toContain('promptStart');
		expect(methods).toContain('commandStart');
		const lineCall = sink.calls.find((c) => c.method === 'commandLine');
		expect(lineCall?.args).toEqual(['ls', true]);
		expect(sink.calls.filter((c) => c.method === 'commandFinished')).toHaveLength(1);
		term.dispose();
	});
});
