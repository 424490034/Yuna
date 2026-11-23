/**
 * 内建命令派发单测：解析、常用命令执行、跨平台路径与失败回退。
 */
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';

import { parseSimpleCommand } from '../builtin/builtinCommandParse';
import type { ShellBuiltinCommandRegistry } from '../builtin/builtinCommandTypes';
import {
	createShellBuiltinCommandRegistry,
	dispatchBuiltinCommand,
} from '../shellBuiltinCore';

/** 当前平台是否 Windows */
const IS_WINDOWS = process.platform === 'win32';

/** 每个用例独立临时目录 */
let workDir: string;

beforeEach(() => {
	workDir = mkdtempSync(path.join(tmpdir(), 'yuna-builtin-'));
});

afterEach(() => {
	rmSync(workDir, { recursive: true, force: true });
});

/**
 * 在临时目录内派发命令。
 * @param command 命令文本
 * @param extra 额外选项
 * @returns 派发结果
 */
function run(command: string, extra: Parameters<typeof dispatchBuiltinCommand>[1] = {}) {
	return dispatchBuiltinCommand(command, { cwd: workDir, env: { PATH: process.env.PATH }, ...extra });
}

/**
 * 写入测试文本文件。
 * @param name 文件名
 * @param content 内容
 * @returns 相对文件名
 */
function writeText(name: string, content: string): string {
	writeFileSync(path.join(workDir, name), content);
	return name;
}

describe('简单命令解析', () => {
	it('解析命令名与带引号参数', () => {
		expect(parseSimpleCommand('cat a.txt "b c.txt"')).toEqual({
			name: 'cat',
			args: ['a.txt', 'b c.txt'],
		});
	});

	it('保留 Windows 路径字面量', () => {
		expect(parseSimpleCommand('cat C:\\temp\\a.txt')).toEqual({
			name: 'cat',
			args: ['C:\\temp\\a.txt'],
		});
	});

	it('含 shell 语法的命令交回系统 shell', () => {
		expect(parseSimpleCommand('echo hi | cat')).toBeNull();
		expect(parseSimpleCommand('cat a > b')).toBeNull();
		expect(parseSimpleCommand('echo $HOME')).toBeNull();
		expect(parseSimpleCommand('cat "unclosed')).toBeNull();
		expect(parseSimpleCommand('FOO=1 echo hi')).toBeNull();
		expect(parseSimpleCommand('   ')).toBeNull();
	});
});

describe('常用内建命令', () => {
	it('echo 支持 -n 与 -e', async () => {
		const plain = await run('echo hello world');
		expect(plain?.stdout).toBe('hello world\n');
		expect(plain?.exitCode).toBe(0);
		expect((await run('echo -n hi'))?.stdout).toBe('hi');
		expect((await run('echo -e "a\\nb"'))?.stdout).toBe('a\nb\n');
	});

	it('true/false 返回对应退出码', async () => {
		expect((await run('true'))?.exitCode).toBe(0);
		expect((await run('false'))?.exitCode).toBe(1);
	});

	it('pwd 输出工作目录', async () => {
		const result = await run('pwd');
		expect(result?.stdout).toBe(`${workDir}\n`);
	});

	it('cat 拼接文件并支持行号', async () => {
		writeText('a.txt', 'one\ntwo\n');
		writeText('b.txt', 'three\n');
		expect((await run('cat a.txt b.txt'))?.stdout).toBe('one\ntwo\nthree\n');
		expect((await run('cat -n a.txt'))?.stdout).toBe('     1\tone\n     2\ttwo\n');
	});

	it('cat 缺失文件返回失败但不抛错', async () => {
		const result = await run('cat missing.txt');
		expect(result?.exitCode).toBe(1);
		expect(result?.failed).toBe(true);
		expect(result?.stderr).toContain('No such file or directory');
	});

	it('head/tail 按行与字节截取', async () => {
		writeText('lines.txt', '1\n2\n3\n4\n5\n');
		expect((await run('head -n 2 lines.txt'))?.stdout).toBe('1\n2\n');
		expect((await run('tail -n 2 lines.txt'))?.stdout).toBe('4\n5\n');
		expect((await run('head -c 3 lines.txt'))?.stdout).toBe('1\n2');
		expect((await run('tail -c 2 lines.txt'))?.stdout).toBe('5\n');
	});

	it('head/tail 不支持选项时回退系统 shell', async () => {
		writeText('lines.txt', '1\n2\n');
		expect(await run('tail -f lines.txt')).toBeNull();
		expect(await run('head --unknown lines.txt')).toBeNull();
	});

	it('wc 统计行/词/字节', async () => {
		writeText('words.txt', 'a b\nc d\n');
		expect((await run('wc -l words.txt'))?.stdout).toBe('2 words.txt\n');
		expect((await run('wc -w -c words.txt'))?.stdout).toBe('4 8 words.txt\n');
	});

	it('ls 列出可见条目，-a 包含隐藏条目', async () => {
		writeText('a.txt', '');
		writeText('b.txt', '');
		writeText('.hidden', '');
		const visible = await run('ls');
		expect(visible?.stdout).toBe('a.txt\nb.txt\n');
		const all = await run('ls -a');
		expect(all?.stdout).toContain('.hidden');
	});
});

describe('which 与 sleep', () => {
	it('which 在 PATH 中定位可执行文件', async () => {
		const toolName = IS_WINDOWS ? 'demo-tool.exe' : 'demo-tool';
		const toolPath = path.join(workDir, toolName);
		writeFileSync(toolPath, '');
		if (!IS_WINDOWS) chmodSync(toolPath, 0o755);
		const result = await run('which demo-tool', { env: { PATH: workDir } });
		expect(result?.stdout.trim()).toBe(toolPath);
		expect(result?.exitCode).toBe(0);
		const silent = await run('which -s demo-tool', { env: { PATH: workDir } });
		expect(silent?.stdout).toBe('');
		expect((await run('which missing-tool', { env: { PATH: workDir } }))?.exitCode).toBe(1);
	});

	it('sleep 支持小数秒并拒绝非法时长', async () => {
		expect((await run('sleep 0.01'))?.exitCode).toBe(0);
		const invalid = await run('sleep not-a-duration');
		expect(invalid?.exitCode).toBe(1);
		expect(invalid?.stderr).toContain('invalid time interval');
	});

	it('sleep 响应取消信号', async () => {
		const controller = new AbortController();
		const pending = run('sleep 10', { signal: controller.signal });
		setTimeout(() => controller.abort(), 5);
		const result = await pending;
		expect(result?.canceled).toBe(true);
		expect(result?.exitCode).toBe(130);
	});
});

describe('注册表与回退', () => {
	it('默认注册表包含常用命令', () => {
		const names = createShellBuiltinCommandRegistry()
			.list()
			.map((command) => command.name);
		expect(names).toEqual(
			expect.arrayContaining([
				'cat',
				'ls',
				'head',
				'tail',
				'wc',
				'which',
				'echo',
				'true',
				'false',
				'pwd',
				'sleep',
			]),
		);
	});

	it('自定义命令可接管派发', async () => {
		const registry: ShellBuiltinCommandRegistry = createShellBuiltinCommandRegistry([]);
		registry.register({
			name: 'hello',
			usage: 'hello',
			run: () => ({ stdout: 'hi\n', stderr: '', exitCode: 0 }),
		});
		const result = await run('hello world', { registry });
		expect(result?.stdout).toBe('hi\n');
	});

	it('未注册命令与关闭派发时返回 null', async () => {
		expect(await run('not-a-real-command-xyz')).toBeNull();
		expect(await run('echo hi', { enabled: false })).toBeNull();
	});
});
