/**
 * lspServerExitDetection — tsserver 退出识别与失败态单测。
 */
import {
	buildProcessExitError,
	buildTsserverExitError,
	isTypeScriptLanguageServer,
	LspServerExitTracker,
	matchTsserverExitLog,
} from '../lspServerExitDetection';

describe('matchTsserverExitLog', () => {
	it('解析带退出码的退出日志', () => {
		expect(matchTsserverExitLog('[tsclient] [tsserver] Exited. Code: 23')).toEqual({
			code: 23,
			abnormal: false,
			raw: '[tsclient] [tsserver] Exited. Code: 23',
		});
	});

	it('解析无退出码的错误退出日志', () => {
		expect(matchTsserverExitLog('[tsclient] [tsserver] Exited with error.')).toEqual({
			code: null,
			abnormal: true,
			raw: '[tsclient] [tsserver] Exited with error.',
		});
	});

	it('普通日志与非退出日志返回 null', () => {
		expect(matchTsserverExitLog('正在加载项目')).toBeNull();
		expect(matchTsserverExitLog('[tsclient] [tsserver] started')).toBeNull();
	});
});

describe('isTypeScriptLanguageServer', () => {
	it('按命令基名识别 typescript-language-server', () => {
		expect(isTypeScriptLanguageServer('typescript-language-server')).toBe(true);
		expect(isTypeScriptLanguageServer('C:\\tools\\typescript-language-server.cmd')).toBe(true);
	});

	it('按参数识别 tsserver 与 typescript-language-server 入口', () => {
		expect(isTypeScriptLanguageServer('node', ['/opt/ls/tsserver.js'])).toBe(true);
		expect(isTypeScriptLanguageServer('node', ['/opt/ls/typescript-language-server'])).toBe(true);
		expect(isTypeScriptLanguageServer('gopls', [])).toBe(false);
	});
});

describe('退出错误构造', () => {
	it('tsserver 退出错误包含退出码与重载提示', () => {
		const error = buildTsserverExitError({
			serverId: 'ts',
			exit: { code: 23, abnormal: false, raw: '' },
		});
		expect(error.message).toContain('tsserver');
		expect(error.message).toContain('23');
		expect(error.message).toContain('lsp reload');
	});

	it('进程退出错误包含退出码、信号与重载提示', () => {
		const error = buildProcessExitError({ serverId: 'ts', code: 1, signal: 'SIGTERM' });
		expect(error.message).toContain('code=1');
		expect(error.message).toContain('signal=SIGTERM');
		expect(error.message).toContain('lsp reload');
	});
});

describe('LspServerExitTracker', () => {
	it('首次失败进入 error 并拒绝全部在途请求', async () => {
		const tracker = new LspServerExitTracker();
		const rejected: Error[] = [];
		tracker.track((error) => rejected.push(error));
		const failure = new Error('boom');
		expect(tracker.fail(failure)).toBe(true);
		expect(tracker.status).toBe('error');
		expect(tracker.failed).toBe(true);
		expect(tracker.error).toBe(failure);
		expect(rejected).toEqual([failure]);
	});

	it('重复失败不覆盖首个原因', () => {
		const tracker = new LspServerExitTracker();
		const first = new Error('first');
		expect(tracker.fail(first)).toBe(true);
		expect(tracker.fail(new Error('second'))).toBe(false);
		expect(tracker.error).toBe(first);
	});

	it('后续请求快速失败抛出记录原因', () => {
		const tracker = new LspServerExitTracker();
		const failure = new Error('exited');
		tracker.fail(failure);
		expect(() => tracker.throwIfFailed()).toThrow('exited');
	});

	it('解绑后的在途请求不再被拒绝', () => {
		const tracker = new LspServerExitTracker();
		const rejected: Error[] = [];
		const detach = tracker.track((error) => rejected.push(error));
		detach();
		tracker.fail(new Error('boom'));
		expect(rejected).toEqual([]);
	});

	it('失败后新登记的在途请求立即被拒绝', () => {
		const tracker = new LspServerExitTracker();
		const failure = new Error('exited');
		tracker.fail(failure);
		const rejected: Error[] = [];
		tracker.track((error) => rejected.push(error));
		expect(rejected).toEqual([failure]);
	});
});
