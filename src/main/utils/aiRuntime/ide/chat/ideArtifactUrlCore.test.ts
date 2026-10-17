import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { IdeArtifactUrlHandler } from './ideArtifactUrlCore';
import { parseInternalUrl } from './ideUrlParseCore';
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
});