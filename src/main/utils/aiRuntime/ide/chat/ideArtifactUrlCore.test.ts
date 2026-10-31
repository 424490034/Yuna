import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { IdeArtifactUrlHandler } from './ideArtifactUrlCore';
import { parseInternalUrl } from './ideUrlParseCore';
import { registerArtifactsDir, resetRegisteredArtifactDirsForTests } from '../registry/registryHelpersCore';
import type { ResolveContext } from './ideUrlRouterTypes';

/** 建临时工作区并预置产物文件 */
async function makeWorkspace(): Promise<{ cwd: string; cleanup: () => Promise<void> }> {
	const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-artifact-'));
	const dir = path.join(cwd, '.yuna', 'shell-output');
	await fs.mkdir(dir, { recursive: true });
	await fs.writeFile(path.join(dir, '1.shell.log'), '# artifact 一\nline2\n', 'utf8');
	await fs.writeFile(path.join(dir, '3.shell.log'), '# artifact 三\n', 'utf8');
	return { cwd, cleanup: () => fs.rm(cwd, { recursive: true, force: true }) };
}

describe('artifact:// handler', () => {
	const handler = new IdeArtifactUrlHandler();

	it('spec：file backing + lines 选择器 + 不可变可链接', () => {
		expect(handler.spec.backing).toBe('file');
		expect(handler.spec.selectors).toBe('lines');
		expect(handler.spec.immutable).toBe(true);
		expect(handler.spec.linkable).toBe(true);
	});

	it('读产物全文 + locate 承载文件', async () => {
		const { cwd, cleanup } = await makeWorkspace();
		try {
			const context: ResolveContext = { cwd };
			const resource = await handler.resolve(parseInternalUrl('artifact://1'), context);
			expect(resource.content).toContain('artifact 一');
			expect(resource.sourcePath).toContain('1.shell.log');
			expect(await handler.locate(parseInternalUrl('artifact://3'), context)).toContain('3.shell.log');
		} finally {
			await cleanup();
		}
	});

	it('未命中列可用编号；locate 未命中返回 null；目录缺失诊断', async () => {
		const { cwd, cleanup } = await makeWorkspace();
		try {
			const context: ResolveContext = { cwd };
			await expect(handler.resolve(parseInternalUrl('artifact://9'), context)).rejects.toThrow(/Available: 1, 3/);
			expect(await handler.locate(parseInternalUrl('artifact://9'), context)).toBeNull();
			const empty = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-artifact-empty-'));
			try {
				await expect(handler.resolve(parseInternalUrl('artifact://1'), { cwd: empty })).rejects.toThrow(
					/No artifacts directory/,
				);
			} finally {
				await fs.rm(empty, { recursive: true, force: true });
			}
		} finally {
			await cleanup();
		}
	});

	it('非数字 id 报错；无 cwd 诚实报错；complete 升序列编号', async () => {
		const { cwd, cleanup } = await makeWorkspace();
		try {
			await expect(handler.resolve(parseInternalUrl('artifact://abc'), { cwd })).rejects.toThrow(/must be numeric/);
			await expect(handler.resolve(parseInternalUrl('artifact://1'), {})).rejects.toThrow(/No session/);
			const completions = await handler.complete(undefined, { cwd });
			expect(completions.map((entry) => entry.value)).toEqual(['1', '3']);
		} finally {
			await cleanup();
		}
	});

	it('seance 源产物目录接入：自身与源目录可读，注册表目录不参与', async () => {
		const { cwd, cleanup } = await makeWorkspace();
		const seanceBase = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-artifact-seance-'));
		const seanceDir = path.join(seanceBase, 'source-session');
		try {
			await fs.mkdir(path.join(seanceDir, 'shell-output'), { recursive: true });
			await fs.writeFile(path.join(seanceDir, 'shell-output', '5.shell.log'), '# 源产物\n', 'utf8');
			const context: ResolveContext = { cwd, seanceSourceArtifactsDir: seanceDir };
			// info seance 模式：被咨询源的产物可读
			const resource = await handler.resolve(parseInternalUrl('artifact://5'), context);
			expect(resource.content).toContain('源产物');
			// info seance 模式：自身 cwd 目录仍在列（own 产物）
			expect(await handler.locate(parseInternalUrl('artifact://1'), context)).toContain('1.shell.log');
		} finally {
			await cleanup();
			await fs.rm(seanceBase, { recursive: true, force: true });
		}
	});

	it('8MB 内联上限：超限 resolve 报错并指引选择器，locate 仍可定位承载文件', async () => {
		const { cwd, cleanup } = await makeWorkspace();
		try {
			const dir = path.join(cwd, '.yuna', 'shell-output');
			const bigPath = path.join(dir, '9.shell.log');
			// info 写入 8MB + 1 字节触发内联上限
			await fs.writeFile(bigPath, Buffer.alloc(8 * 1024 * 1024 + 1, 0x61));
			const context: ResolveContext = { cwd };
			await expect(handler.resolve(parseInternalUrl('artifact://9'), context)).rejects.toThrow(
				/full internal resolution is blocked/,
			);
			await expect(handler.resolve(parseInternalUrl('artifact://9'), context)).rejects.toThrow(/:1-3000/);
			expect(await handler.locate(parseInternalUrl('artifact://9'), context)).toContain('9.shell.log');
		} finally {
			await cleanup();
		}
	});

	it('complete 结果经补全缓存复用（TTL 内新增编号不可见，过期后可见）', async () => {
		const { cwd, cleanup } = await makeWorkspace();
		try {
			const context: ResolveContext = { cwd };
			const first = await handler.complete(undefined, context);
			expect(first.map((entry) => entry.value)).toEqual(['1', '3']);
			// info TTL 内新增文件走缓存（不重扫）
			await fs.writeFile(path.join(cwd, '.yuna', 'shell-output', '7.shell.log'), 'x', 'utf8');
			const cached = await handler.complete(undefined, context);
			expect(cached.map((entry) => entry.value)).toEqual(['1', '3']);
			// info 过期后重扫可见新编号
			await new Promise((resolve) => setTimeout(resolve, 2100));
			const refreshed = await handler.complete(undefined, context);
			expect(refreshed.map((entry) => entry.value)).toEqual(['1', '3', '7']);
		} finally {
			await cleanup();
		}
	});

	it('扫描目录项类型错误（ENOTDIR）不被吞成空清单（仅 ENOENT 视为缺失）', async () => {
		const { cwd, cleanup } = await makeWorkspace();
		try {
			const dir = path.join(cwd, '.yuna', 'shell-output');
			await fs.rm(dir, { recursive: true, force: true });
			// info 同名文件顶替目录：readdir 返回 ENOTDIR（非 ENOENT），必须上抛
			await fs.writeFile(dir, 'not a directory', 'utf8');
			await expect(handler.complete(undefined, { cwd })).rejects.toThrow(/ENOTDIR/);
		} finally {
			await cleanup();
		}
	});

	it('注册表兜底目录无条件参与：无 cwd/pinned 也能枚举与读取', async () => {
		const registryDir = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-artifact-reg-'));
		const cancel = registerArtifactsDir(registryDir);
		try {
			await fs.mkdir(path.join(registryDir, 'shell-output'), { recursive: true });
			await fs.writeFile(path.join(registryDir, 'shell-output', '8.shell.log'), '# 登记表产物\n', 'utf8');
			// info 既无 cwd 也无 pinned：兜底仍按登记表目录定位产物
			const completions = await handler.complete(undefined, {});
			expect(completions.map((entry) => entry.value)).toContain('8');
			const resource = await handler.resolve(parseInternalUrl('artifact://8'), {});
			expect(resource.content).toContain('登记表产物');
		} finally {
			cancel();
			resetRegisteredArtifactDirsForTests();
			await fs.rm(registryDir, { recursive: true, force: true });
		}
	});
});