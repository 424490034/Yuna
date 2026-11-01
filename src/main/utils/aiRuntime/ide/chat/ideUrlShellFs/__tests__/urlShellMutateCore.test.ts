/**
 * @jest-environment node
 */
// info 变更核心：rename/link 的同 scheme 宿主落盘与跨 scheme EXDEV 拒绝（先于门禁判定）
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import { createUrlShellFixture, type UrlShellFixture } from './helpers/urlShellFixture';
import { expectUrlFsCode } from './helpers/urlShellAssert';

describe('命令通道 URL 文件系统：rename/link 变更', () => {
	let fixture: UrlShellFixture;

	beforeEach(async () => {
		fixture = await createUrlShellFixture();
	});

	afterEach(async () => {
		await fixture.dispose();
	});

	it('rename 同 scheme：local:// 条目被宿主 rename 移动且内容逐字保留', async () => {
		const session = fixture.makeSession();
		await session.rename('local://hello.txt', 'local://renamed.txt');
		expect(await fs.readFile(path.join(fixture.localRoot, 'renamed.txt'), 'utf8')).toBe('hello url shell\n');
		await expect(fs.stat(path.join(fixture.localRoot, 'hello.txt'))).rejects.toThrow();
		await session.dispose();
	});

	it('link 同 scheme：local:// 硬链接指向同一内容', async () => {
		const session = fixture.makeSession();
		await session.link('local://hello.txt', 'local://hardlink.txt');
		expect(await fs.readFile(path.join(fixture.localRoot, 'hardlink.txt'), 'utf8')).toBe('hello url shell\n');
		await session.dispose();
	});

	it('rename 跨 scheme（local:// → shx://）：EXDEV 且源条目不动', async () => {
		const session = fixture.makeSession();
		await expectUrlFsCode(session.rename('local://hello.txt', 'shx://hello.txt'), 'EXDEV');
		expect(await fs.readFile(path.join(fixture.localRoot, 'hello.txt'), 'utf8')).toBe('hello url shell\n');
		await session.dispose();
	});

	it('link 跨 scheme（local:// → shx://）：EXDEV', async () => {
		const session = fixture.makeSession();
		await expectUrlFsCode(session.link('local://hello.txt', 'shx://hello.txt'), 'EXDEV');
		await session.dispose();
	});

	it('rename 虚拟 scheme：非 file-backed 报 ENOTSUP', async () => {
		const session = fixture.makeSession();
		await expectUrlFsCode(session.rename('vmd://guide/step1.md', 'vmd://guide/renamed.md'), 'ENOTSUP');
		await session.dispose();
	});

	it('rename 目标写档位超限：EACCES（fail-closed，无审批缝）', async () => {
		await fs.writeFile(path.join(fixture.localRoot, 'gate.txt'), 'gate\n', 'utf8');
		const session = fixture.makeSession();
		await expectUrlFsCode(session.rename('shx://gate.txt', 'shx://gate2.txt'), 'EACCES');
		await session.dispose();
	});

	it('rename 源缺失：ENOENT', async () => {
		const session = fixture.makeSession();
		await expectUrlFsCode(session.rename('local://no-such.txt', 'local://x.txt'), 'ENOENT');
		await session.dispose();
	});

	it('link 目标已存在：宿主 EEXIST 原样直通', async () => {
		const session = fixture.makeSession();
		await expectUrlFsCode(session.link('local://hello.txt', 'local://hello.txt'), 'EEXIST');
		await session.dispose();
	});
});
