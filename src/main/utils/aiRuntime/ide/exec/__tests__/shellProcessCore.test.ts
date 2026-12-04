/**
 * shell 进程真实执行单测：启动/退出/超时/取消、脚本前置与 URL 改写。
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import {
	buildShellProcessProcSpec,
	createShellProcess,
	resolveShellProcessInvocation,
	runShellProcess,
	shellProcessSpecFromRunCommand,
} from '../shellProcessCore';

/** 当前平台是否 Windows */
const IS_WINDOWS = process.platform === 'win32';
/** 输出 hi 的平台命令 */
const PRINT_HI = IS_WINDOWS ? "Write-Output 'hi'" : "printf '%s\\n' hi";
/** 退出码 7 的平台命令 */
const EXIT_SEVEN = 'exit 7';
/** 长睡眠命令（超时/取消用） */
const SLEEP_LONG = IS_WINDOWS ? 'Start-Sleep -Seconds 5' : 'sleep 5';

describe('shell 进程真实执行', () => {
	it('启动并按退出码结束', async () => {
		const result = await runShellProcess({ command: PRINT_HI }, { timeoutMs: 15_000 });
		expect(result.exitCode).toBe(0);
		expect(result.stdout).toContain('hi');
		expect(result.timedOut).toBe(false);
		expect(result.canceled).toBe(false);
		expect(result.trace?.exited).toEqual({ by: 'exit', code: 0, signal: null });
	});

	it('onUpdate 收到行级增量并保留尾行', async () => {
		const texts: string[] = [];
		const result = await runShellProcess(
			{ command: PRINT_HI },
			{
				timeoutMs: 15_000,
				onUpdate: (update) => {
					texts.push(update.text);
				},
			},
		);
		expect(result.exitCode).toBe(0);
		expect(texts.join('')).toContain('hi');
	});

	it('非零退出码原样透传', async () => {
		const result = await runShellProcess({ command: EXIT_SEVEN }, { timeoutMs: 15_000 });
		expect(result.exitCode).toBe(7);
		expect(result.trace?.exited).toEqual({ by: 'exit', code: 7, signal: null });
	});

	it('超时终止进程并标记 timedOut', async () => {
		const result = await runShellProcess({ command: SLEEP_LONG }, { timeoutMs: 300 });
		expect(result.timedOut).toBe(true);
		expect(result.canceled).toBe(false);
		expect(result.trace?.exited.by).toBe('signal');
	});

	it('显式取消终止进程并标记 canceled', async () => {
		const handle = await createShellProcess({ command: SLEEP_LONG }, { timeoutMs: 15_000 });
		await new Promise((resolve) => setTimeout(resolve, 150));
		const result = await handle.cancel();
		expect(result.canceled).toBe(true);
		expect(result.timedOut).toBe(false);
	});
});

describe('shell 进程脚本与 URL 前置', () => {
	it('source 脚本在命令前生效', async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-shell-src-'));
		try {
			const script = path.join(dir, IS_WINDOWS ? 'env.ps1' : 'env.sh');
			await fs.writeFile(
				script,
				IS_WINDOWS ? "$env:SHELL_PROCESS_TEST = 'ok'\n" : 'export SHELL_PROCESS_TEST=ok\n',
			);
			const command = IS_WINDOWS
				? 'Write-Output $env:SHELL_PROCESS_TEST'
				: 'printf "%s\\n" "$SHELL_PROCESS_TEST"';
			const result = await runShellProcess({ command, source: script }, { timeoutMs: 15_000 });
			expect(result.exitCode).toBe(0);
			expect(result.stdout.trim()).toBe('ok');
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it('内建命令定义在用户命令前生效', async () => {
		const definition = IS_WINDOWS
			? "function hello { Write-Output 'builtin' }"
			: "hello() { printf '%s\\n' builtin; }";
		const result = await runShellProcess(
			{ command: 'hello' },
			{ timeoutMs: 15_000, builtins: [{ name: 'hello', definition }] },
		);
		expect(result.exitCode).toBe(0);
		expect(result.stdout.trim()).toBe('builtin');
	});

	it('URL 基建在交给宿主 shell 前改写命令', async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-shell-url-'));
		try {
			const file = path.join(dir, 'hello.txt');
			await fs.writeFile(file, 'url-ok');
			const command = IS_WINDOWS ? 'Get-Content local://hello.txt' : 'cat local://hello.txt';
			const result = await runShellProcess(
				{ command },
				{
					timeoutMs: 15_000,
					urlBacking: async (url) => (url === 'local://hello.txt' ? file : undefined),
				},
			);
			expect(result.exitCode).toBe(0);
			expect(result.stdout.trim()).toBe('url-ok');
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});
});

describe('shell 进程契约映射', () => {
	it('run_command 输入映射为命令规格', () => {
		expect(shellProcessSpecFromRunCommand({ command: 'git status', cwd: '/repo' })).toEqual({
			command: 'git status',
			cwd: '/repo',
		});
	});

	it('生成守护进程进程规格（pty 关闭）', async () => {
		const spec = await buildShellProcessProcSpec({ command: 'echo hi' }, { cwd: process.cwd() });
		expect(spec.pty).toBe(false);
		expect(spec.application.length).toBeGreaterThan(0);
		expect(spec.args.length).toBeGreaterThan(0);
		expect(path.isAbsolute(spec.cwd)).toBe(true);
		expect(typeof (spec.env.PATH ?? spec.env.Path)).toBe('string');
	});

	it('解析调用形态保留 shell 与命令', async () => {
		const invocation = await resolveShellProcessInvocation({ command: 'echo hi' });
		expect(invocation.application.length).toBeGreaterThan(0);
		expect(invocation.args.at(-1)).toBe(invocation.command);
	});
});
