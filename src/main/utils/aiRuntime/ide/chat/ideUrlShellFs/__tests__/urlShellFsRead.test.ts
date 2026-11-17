/**
 * @jest-environment node
 */
// info 命令通道 URL 文件系统：读路径端到端（真实临时目录 + 真实 handler + 真实子进程）
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import { createUrlShellFixture, type UrlShellFixture } from './helpers/urlShellFixture';
import { UrlFsError } from '../types';

/** 去除 shell 路径外层引号（改写器按平台对含反斜杠/空格的路径加引号） */
function unquoteShellOperand(value: string): string {
	const trimmed = value.trim();
	if (
		(trimmed.startsWith('"') && trimmed.endsWith('"')) ||
		(trimmed.startsWith("'") && trimmed.endsWith("'"))
	) {
		return trimmed.slice(1, -1);
	}
	return trimmed;
}

/** 从改写后命令中取出重定向目标之后的操作数（断言用） */
function operandOf(command: string): string {
	const parts = command.trim().split(/\s+/);
	return unquoteShellOperand(parts[parts.length - 1] ?? '');
}

/**
 * 提取命令中 cd 的目标并去引号。
 * 引号策略随平台（Windows cmd / 其余 posix），断言只校验语义路径不绑定引号。
 * @param command 改写后的命令
 * @returns 去引号后的 cd 目标；未命中返回空串
 */
function cdTargetOf(command: string): string {
	const matched = /(?:^|\s)cd\s+(?:"([^"]*)"|'([^']*)'|(\S+))/.exec(command);
	return matched?.[1] ?? matched?.[2] ?? matched?.[3] ?? '';
}

describe('命令通道 URL 文件系统：读路径', () => {
	let fixture: UrlShellFixture;

	beforeEach(async () => {
		fixture = await createUrlShellFixture();
	});

	afterEach(async () => {
		await fixture.dispose();
	});

	it('cat local://hello.txt 改写为真实宿主路径，前缀内容逐字一致', async () => {
		const session = fixture.makeSession();
		const prepared = await session.prepareCommand('cat local://hello.txt');
		expect(prepared.rewritten).toBe(true);
		expect(prepared.command).toContain(path.join(fixture.localRoot, 'hello.txt'));
		const text = Buffer.from(await session.readPrefix('local://hello.txt', 1024)).toString('utf8');
		expect(text).toBe('hello url shell\n');
		await session.dispose();
	});

	it('端到端：改写命令的操作数被真实子进程按 shell 语义读出（非 mock）', async () => {
		const session = fixture.makeSession();
		const prepared = await session.prepareCommand('cat local://hello.txt');
		const operand = operandOf(prepared.command);
		// info 用真实子进程读取改写后的操作数：内容与 URL 资源逐字一致
		const script = 'process.stdout.write(require("node:fs").readFileSync(process.argv[1], "utf8"))';
		const run = spawnSync(process.execPath, ['-e', script, operand], { encoding: 'utf8' });
		expect(run.status).toBe(0);
		expect(run.stdout).toBe('hello url shell\n');
		await session.dispose();
	});

	it('端到端：真实 bash 执行改写命令（无 bash 环境跳过）', async () => {
		const probe = spawnSync('bash', ['-c', 'echo ok'], { encoding: 'utf8' });
		if (probe.error || probe.status !== 0) {
			expect(probe.status).not.toBe(0);
			return;
		}
		const session = fixture.makeSession();
		const prepared = await session.prepareCommand('cat local://hello.txt');
		const run = spawnSync('bash', ['-c', prepared.command], { encoding: 'utf8' });
		expect(run.status).toBe(0);
		expect(run.stdout).toBe('hello url shell\n');
		await session.dispose();
	});

	it('cd local://docs：目标改写为宿主目录且可解析为工作目录', async () => {
		const session = fixture.makeSession();
		const prepared = await session.prepareCommand('cd local://docs && ls -la');
		expect(cdTargetOf(prepared.command)).toBe(
			path.normalize(path.join(fixture.localRoot, 'docs')),
		);
		const cwd = await session.resolveCwd('local://docs');
		expect(cwd).toBe(path.join(fixture.localRoot, 'docs'));
		expect((await fs.stat(cwd)).isDirectory()).toBe(true);
		await session.dispose();
	});

	it('cd 的 glob 目标必须唯一命中（多命中报 EINVAL）', async () => {
		const session = fixture.makeSession();
		await expect(session.prepareCommand('cd local://docs/*.md')).rejects.toThrow(/exactly one path/);
		await session.dispose();
	});

	it('stat：宿主文件带尺寸与 mtime；目录与虚拟资源按语义上报', async () => {
		const session = fixture.makeSession();
		const file = await session.stat('local://hello.txt');
		expect(file.type).toBe('file');
		expect(file.size).toBe('hello url shell\n'.length);
		expect(file.mtimeMs).toBeGreaterThan(0);
		const dir = await session.stat('local://docs');
		expect(dir.type).toBe('directory');
		// info 虚拟资源：内容字节即尺寸、无宿主时间
		const virtual = await session.stat('vmd://guide/step1.md');
		expect(virtual.type).toBe('file');
		expect(virtual.mtimeMs).toBe(0);
		expect(virtual.size).toBe('content:guide/step1.md'.length);
		await session.dispose();
	});

	it('glob：file-backed 单段 * 不跨目录；** 跨段收集全部命中', async () => {
		const session = fixture.makeSession();
		const single = await session.prepareCommand('cat local://docs/*.md');
		const singlePaths = single.command.replace(/^cat\s+/, '').split(' ').map(operandOf);
		expect(singlePaths).toHaveLength(2);
		for (const item of singlePaths) {
			expect(item.endsWith('.md')).toBe(true);
			expect(item.includes(`nested${path.sep}`)).toBe(false);
			expect((await fs.stat(item)).isFile()).toBe(true);
		}
		const recursive = await session.prepareCommand('cat local://**/*.md');
		const recursivePaths = recursive.command.replace(/^cat\s+/, '').split(' ');
		expect(recursivePaths).toHaveLength(3);
		await session.dispose();
	});

	it('glob：零命中报 ENOENT（模型可感知，不静默透传）', async () => {
		const session = fixture.makeSession();
		await expect(session.prepareCommand('cat local://docs/*.txt')).rejects.toThrow(UrlFsError);
		await expect(session.prepareCommand('cat local://docs/*.txt')).rejects.toThrow(/No matches/);
		await session.dispose();
	});

	it('glob：虚拟容器经 enumerate 展开并物化为真实文件', async () => {
		const session = fixture.makeSession();
		const prepared = await session.prepareCommand('cat vmd://guide/*.md');
		const paths = prepared.command.replace(/^cat\s+/, '').split(' ').map(operandOf);
		expect(paths).toHaveLength(2);
		expect(Buffer.from(await session.readPrefix(paths[0], 1024)).toString('utf8')).toBe(
			'content:guide/step1.md',
		);
		// info finalize 清理物化临时目录
		expect(prepared.tempDir).not.toBeNull();
		await session.finalize(prepared);
		await expect(fs.stat(prepared.tempDir as string)).rejects.toThrow();
		await session.dispose();
	});

	it('虚拟资源读：物化临时文件承载渲染内容', async () => {
		const session = fixture.makeSession();
		const prepared = await session.prepareCommand('cat vmd://guide/step2.md');
		expect(prepared.rewritten).toBe(true);
		const operand = operandOf(prepared.command);
		expect(await fs.readFile(operand, 'utf8')).toBe('content:guide/step2.md');
		await session.finalize(prepared);
		await session.dispose();
	});

	it('readDirectory 钩子消费：仅列举能力的虚拟目录物化为可读子树', async () => {
		const session = fixture.makeSession();
		const prepared = await session.prepareCommand('ls vdr://');
		const dir = operandOf(prepared.command);
		expect((await fs.stat(dir)).isDirectory()).toBe(true);
		expect(await fs.readFile(path.join(dir, 'a.txt'), 'utf8')).toBe('file:a.txt');
		expect(await fs.readFile(path.join(dir, 'sub', 'b.txt'), 'utf8')).toBe('file:sub/b.txt');
		await session.finalize(prepared);
		await session.dispose();
	});

	it('读档位门禁：readTier 超过命令档位报 EACCES', async () => {
		const session = fixture.makeSession({ tier: 'read' });
		await expect(session.prepareCommand('cat shr://thing')).rejects.toThrow(UrlFsError);
		await expect(session.prepareCommand('cat shr://thing')).rejects.toThrow(/needs exec approval/);
		await session.dispose();
	});

	it('不可路由 scheme：file/http/未注册与传输类 ssh 原样交给真实命令', async () => {
		const session = fixture.makeSession();
		// info 不可路由：不改写、不报 No handler，真实 shell 自行处理
		const fileUri = await session.prepareCommand('cat file:///tmp/x');
		expect(fileUri.rewritten).toBe(false);
		expect(fileUri.command).toBe('cat file:///tmp/x');
		const https = await session.prepareCommand('git clone https://github.com/a/b.git');
		expect(https.rewritten).toBe(false);
		expect(https.command).toBe('git clone https://github.com/a/b.git');
		const unknown = await session.prepareCommand('cat nosuchscheme://x');
		expect(unknown.rewritten).toBe(false);
		expect(unknown.command).toBe('cat nosuchscheme://x');
		await session.dispose();
	});

	it('传输类 ssh://：外部命令参数保持字面量（shellRewrite:false）', async () => {
		const session = fixture.makeSession();
		const prepared = await session.prepareCommand('git clone ssh://git@github.com/a/b.git');
		expect(prepared.rewritten).toBe(false);
		expect(prepared.command).toBe('git clone ssh://git@github.com/a/b.git');
		await session.dispose();
	});

	it('out:// 读拒绝：write-only 语义（EACCES）', async () => {
		const session = fixture.makeSession();
		await expect(session.resolvePath('out://')).rejects.toThrow(/write-only/);
		await expect(session.prepareCommand('cat < out://')).rejects.toThrow(/write-only/);
		await session.dispose();
	});
});
