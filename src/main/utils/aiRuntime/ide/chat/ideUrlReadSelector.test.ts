import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { IdeUrlRouter } from './ideUrlRouterCore';
import { IdeArtifactUrlHandler } from './ideArtifactUrlCore';
import { executeInternalUrlRead } from './ideUrlDispatch';
import type { ResolveContext } from './ideUrlRouterTypes';

/** 建临时工作区并预置 artifact 文件（10 行便于范围切片） */
async function makeEnv(): Promise<{ context: ResolveContext; root: string }> {
	IdeUrlRouter.resetForTests();
	IdeUrlRouter.instance().register(new IdeArtifactUrlHandler());
	const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-read-sel-'));
	const dir = path.join(root, '.yuna', 'shell-output');
	await fs.mkdir(dir, { recursive: true });
	const lines = Array.from({ length: 10 }, (_, index) => `line-${index + 1}`);
	await fs.writeFile(path.join(dir, '1.shell.log'), lines.join('\n'), 'utf8');
	return { context: { cwd: root }, root };
}

describe('read 分流：文件管道与读选择器', () => {
	it('file-backed 无选择器：全文', async () => {
		const env = await makeEnv();
		try {
			const out = await executeInternalUrlRead('artifact://1', { enabled: true, context: env.context });
			expect(out).toContain('line-1');
			expect(out).toContain('line-10');
		} finally {
			await fs.rm(env.root, { recursive: true, force: true });
		}
	});

	it('行范围选择器：:3-5 切片；:raw 原样；尾部 :raw:2-3', async () => {
		const env = await makeEnv();
		try {
			const range = await executeInternalUrlRead('artifact://1:3-5', { enabled: true, context: env.context });
			expect(range).toBe('line-3\nline-4\nline-5');
			const raw = await executeInternalUrlRead('artifact://1:raw', { enabled: true, context: env.context });
			expect(raw).toContain('line-1');
			const rawRange = await executeInternalUrlRead('artifact://1:raw:2-3', { enabled: true, context: env.context });
			expect(rawRange).toBe('line-2\nline-3');
			const single = await executeInternalUrlRead('artifact://1:7', { enabled: true, context: env.context });
			expect(single).toBe('line-7');
			const tail = await executeInternalUrlRead('artifact://1:-2', { enabled: true, context: env.context });
			expect(tail).toBe('line-9\nline-10');
		} finally {
			await fs.rm(env.root, { recursive: true, force: true });
		}
	});

	it('非法选择器报错文本；未命中文件给路由错误文本', async () => {
		const env = await makeEnv();
		try {
			const bad = await executeInternalUrlRead('artifact://1:abc', { enabled: true, context: env.context });
			expect(bad).toContain('error:');
			const missing = await executeInternalUrlRead('artifact://9', { enabled: true, context: env.context });
			expect(missing).toContain('error:');
			expect(missing).toContain('Available');
		} finally {
			await fs.rm(env.root, { recursive: true, force: true });
		}
	});

	it('图片目标给定位提示（文本通道）', async () => {
		const env = await makeEnv();
		try {
			const dir = path.join(env.root, '.yuna', 'shell-output');
			await fs.writeFile(path.join(dir, '2.shell.log'), Buffer.from([0x89, 0x50]));
			await fs.rename(path.join(dir, '2.shell.log'), path.join(dir, '2.png'));
			const out = await executeInternalUrlRead('artifact://2', { enabled: true, context: env.context });
			// info 图片目标给定位提示并引导 view_image（图片渲染走独立通道）
			expect(out).toContain('image resource at');
			expect(out).toContain('view_image');
		} finally {
			await fs.rm(env.root, { recursive: true, force: true });
		}
	});
});