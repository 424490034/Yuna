/**
 * run_command 内建命令运行时单测：接管、回退、取消与超时。
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';

import { runCommandBuiltin } from '../runCommandBuiltinCore';

/** 每个用例独立临时目录 */
let workDir: string;

beforeEach(() => {
	workDir = mkdtempSync(path.join(tmpdir(), 'yuna-run-builtin-'));
});

afterEach(() => {
	rmSync(workDir, { recursive: true, force: true });
});

/**
 * 在临时目录内执行内建命令。
 * @param command 命令文本
 * @param extra 额外选项
 * @returns 运行时结果
 */
function run(command: string, extra: Partial<Parameters<typeof runCommandBuiltin>[0]> = {}) {
	return runCommandBuiltin({
		command,
		cwd: workDir,
		env: { PATH: process.env.PATH },
		...extra,
	});
}

describe('run_command 内建命令接管', () => {
	it('echo 走进程内实现并返回真实输出', async () => {
		const result = await run('echo runtime-builtin');
		expect(result).not.toBeNull();
		expect(result?.exitCode).toBe(0);
		expect(result?.failed).toBe(false);
		expect(result?.stdout).toBe('runtime-builtin\n');
	});

	it('cat/pwd 使用工作目录解析相对路径', async () => {
		writeFileSync(path.join(workDir, 'note.txt'), 'alpha\n');
		const cat = await run('cat note.txt');
		expect(cat?.stdout).toBe('alpha\n');
		const pwd = await run('pwd');
		expect(pwd?.stdout.trim()).toBe(workDir);
	});

	it('未注册命令与复合命令返回 null，交回真实系统 shell', async () => {
		expect(await run('yuna-not-a-real-command-xyz')).toBeNull();
		expect(await run('echo hi | cat')).toBeNull();
		expect(await run('cat note.txt > out.txt')).toBeNull();
	});

	// info 仅 Windows cmd 需要 %NAME% 展开语义
	if (process.platform === 'win32') {
		it('cmd 变量展开交给真实系统 shell', async () => {
			expect(await run('echo %PATH%')).toBeNull();
		});
	}
});

describe('run_command 内建命令取消与超时', () => {
	it('取消信号中止长命令并标记 canceled', async () => {
		const controller = new AbortController();
		const pending = run('sleep 10', { signal: controller.signal });
		setTimeout(() => controller.abort(), 10);
		const result = await pending;
		expect(result?.canceled).toBe(true);
		expect(result?.failed).toBe(true);
		expect(result?.exitCode).toBe(130);
	});

	it('截止时间到达时返回 timedOut 且不等待命令自然结束', async () => {
		const startedAt = Date.now();
		const result = await run('sleep 10', { timeoutMs: 30 });
		expect(result?.timedOut).toBe(true);
		expect(result?.failed).toBe(true);
		expect(result?.exitCode).toBe(-1);
		expect(Date.now() - startedAt).toBeLessThan(2_000);
	});

	it('非内建命令在取消后返回 null 由系统 shell 处理', async () => {
		const controller = new AbortController();
		controller.abort();
		const result = await run('yuna-not-a-real-command-xyz', { signal: controller.signal });
		expect(result).toBeNull();
	});
});
