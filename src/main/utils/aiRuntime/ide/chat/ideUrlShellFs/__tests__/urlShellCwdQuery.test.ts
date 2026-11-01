/**
 * @jest-environment node
 */
// info 查询面：URL 作命令工作目录的解析（档位校验 + 目录存在 + containment）
import * as path from 'node:path';

import { createUrlShellFixture, type UrlShellFixture } from './helpers/urlShellFixture';
import { expectUrlFsCode } from './helpers/urlShellAssert';

describe('命令通道 URL 文件系统：resolveCwd', () => {
	let fixture: UrlShellFixture;

	beforeEach(async () => {
		fixture = await createUrlShellFixture();
	});

	afterEach(async () => {
		await fixture.dispose();
	});

	it('成功分支：local://docs 解析为根内真实目录', async () => {
		const session = fixture.makeSession();
		const cwd = await session.resolveCwd('local://docs');
		expect(cwd).toBe(path.join(fixture.localRoot, 'docs'));
		expect(cwd).toBe(path.resolve(cwd));
		await session.dispose();
	});

	it('containment 通过分支：根内目录（esc://in）正常解析', async () => {
		const session = fixture.makeSession();
		const cwd = await session.resolveCwd('esc://in');
		expect(cwd.endsWith(path.join('esc-root', 'in'))).toBe(true);
		await session.dispose();
	});

	it('失败分支：目录缺失报 ENOENT', async () => {
		const session = fixture.makeSession();
		await expectUrlFsCode(session.resolveCwd('local://no-such-dir'), 'ENOENT');
		await session.dispose();
	});

	it('失败分支：目标是文件报 ENOTDIR', async () => {
		const session = fixture.makeSession();
		await expectUrlFsCode(session.resolveCwd('local://hello.txt'), 'ENOTDIR');
		await session.dispose();
	});

	it('失败分支：读档位超限报 EACCES（档位校验）', async () => {
		const session = fixture.makeSession({ tier: 'read' });
		await expectUrlFsCode(session.resolveCwd('shr://thing'), 'EACCES');
		await session.dispose();
	});

	it('失败分支：定位逃出 scheme 根报 EACCES（containment）', async () => {
		const session = fixture.makeSession();
		await expectUrlFsCode(session.resolveCwd('esc://out/sub'), 'EACCES');
		await session.dispose();
	});
});
