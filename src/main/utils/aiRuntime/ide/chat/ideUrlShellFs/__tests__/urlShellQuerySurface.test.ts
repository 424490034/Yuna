/**
 * @jest-environment node
 */
// info 查询面生产就绪：stat / readPrefix / resolvePath 的语义稳定性与无隐藏副作用
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { createUrlShellFixture, type UrlShellFixture } from './helpers/urlShellFixture';
import { expectUrlFsCode } from './helpers/urlShellAssert';

/** 受控临时根结果 */
interface ControlledTempRoot {
	/** 受控临时根绝对路径 */
	controlled: string;
	/** 删除受控临时根 */
	cleanup(): Promise<void>;
}

/**
 * 创建受控临时根（会话 tempRootDir 注入；隐藏副作用断言隔离并行测试）。
 * @returns 受控目录与清理函数
 */
async function createControlledTempRoot(): Promise<ControlledTempRoot> {
	const controlled = await fs.mkdtemp(path.join(os.tmpdir(), 'urlshell-query-tmp-'));
	return {
		controlled,
		async cleanup() {
			await fs.rm(controlled, { recursive: true, force: true });
		},
	};
}

/**
 * 统计受控临时根下的 yuna-urlfs-* 条目数（隐藏副作用探测）。
 * @param controlled 受控临时根
 * @returns yuna-urlfs-* 条目数
 */
async function countSessionTempEntries(controlled: string): Promise<number> {
	const entries = await fs.readdir(controlled).catch(() => [] as string[]);
	return entries.filter((name) => name.startsWith('yuna-urlfs-')).length;
}

describe('命令通道 URL 文件系统：查询面（stat/readPrefix/resolvePath）', () => {
	let fixture: UrlShellFixture;

	beforeEach(async () => {
		fixture = await createUrlShellFixture();
	});

	afterEach(async () => {
		await fixture.dispose();
	});

	it('stat：宿主路径直通文件系统元数据', async () => {
		const session = fixture.makeSession();
		const file = await session.stat(path.join(fixture.localRoot, 'hello.txt'));
		expect(file.type).toBe('file');
		expect(file.size).toBe('hello url shell\n'.length);
		const dir = await session.stat(fixture.localRoot);
		expect(dir.type).toBe('directory');
		await session.dispose();
	});

	it('stat：宿主缺失路径报 ENOENT', async () => {
		const session = fixture.makeSession();
		await expectUrlFsCode(session.stat(path.join(fixture.localRoot, 'no-such.txt')), 'ENOENT');
		await session.dispose();
	});

	it('stat：虚拟资源零宿主时间且无临时目录落盘（无隐藏副作用）', async () => {
		const { controlled, cleanup } = await createControlledTempRoot();
		try {
			const session = fixture.makeSession({ tempRootDir: controlled });
			const before = await countSessionTempEntries(controlled);
			const virtual = await session.stat('vmd://guide/step1.md');
			expect(virtual).toEqual({ type: 'file', size: 'content:guide/step1.md'.length, mtimeMs: 0 });
			const after = await countSessionTempEntries(controlled);
			expect(after).toBe(before);
			await session.dispose();
		} finally {
			await cleanup();
		}
	});

	it('readPrefix：宿主路径按 maxBytes 截断且零字节返回空', async () => {
		const session = fixture.makeSession();
		const hostPath = path.join(fixture.localRoot, 'hello.txt');
		expect(Buffer.from(await session.readPrefix(hostPath, 5)).toString('utf8')).toBe('hello');
		expect((await session.readPrefix(hostPath, 0)).length).toBe(0);
		await session.dispose();
	});

	it('readPrefix：目录输入报 EISDIR', async () => {
		const session = fixture.makeSession();
		await expectUrlFsCode(session.readPrefix(fixture.localRoot, 16), 'EISDIR');
		await session.dispose();
	});

	it('readPrefix：maxBytes 非法（负数/非整数）报 EINVAL', async () => {
		const session = fixture.makeSession();
		const hostPath = path.join(fixture.localRoot, 'hello.txt');
		await expectUrlFsCode(session.readPrefix(hostPath, -1), 'EINVAL');
		await expectUrlFsCode(session.readPrefix(hostPath, 1.5), 'EINVAL');
		await session.dispose();
	});

	it('readPrefix：URL 缺失资源报 ENOENT（errno 对齐）', async () => {
		const session = fixture.makeSession();
		await expectUrlFsCode(session.readPrefix('local://no-such.txt', 16), 'ENOENT');
		await session.dispose();
	});

	it('readPrefix：虚拟资源经物化临时文件读出渲染内容', async () => {
		const session = fixture.makeSession();
		const bytes = await session.readPrefix('vmd://guide/step1.md', 1024);
		expect(Buffer.from(bytes).toString('utf8')).toBe('content:guide/step1.md');
		await session.dispose();
	});

	it('resolvePath：URL 解析为可读宿主路径', async () => {
		const session = fixture.makeSession();
		const target = await session.resolvePath('local://hello.txt');
		expect(await fs.readFile(target, 'utf8')).toBe('hello url shell\n');
		await session.dispose();
	});

	it('resolvePath：write-only 档（out://）读解析拒绝 EACCES', async () => {
		const session = fixture.makeSession();
		await expectUrlFsCode(session.resolvePath('out://'), 'EACCES');
		await session.dispose();
	});

	it('resolvePath：虚拟资源物化为承载渲染内容的宿主文件', async () => {
		const session = fixture.makeSession();
		const target = await session.resolvePath('vmd://guide/step2.md');
		expect(await fs.readFile(target, 'utf8')).toBe('content:guide/step2.md');
		await session.dispose();
	});
});
