/**
 * @jest-environment node
 */
// info 命令改写：--opt=URL 值形态改写（整词 URL 之外，--name=URL 的值部分同样改写）
import * as path from 'node:path';

import { createUrlShellFixture, type UrlShellFixture } from './helpers/urlShellFixture';

/**
 * 提取命令中某个 `--opt=` 选项的值并去引号。
 * 引号策略随平台（Windows cmd / 其余 posix），断言只校验语义路径不绑定引号。
 * @param command 改写后的命令
 * @param option 选项名（含前缀 --）
 * @returns 去引号后的选项值；未命中返回空串
 */
function optionValueOf(command: string, option: string): string {
	const prefix = `${option}=`;
	const start = command.indexOf(prefix);
	if (start === -1) return '';
	const rest = command.slice(start + prefix.length);
	const quoted = /^(?:"([^"]*)"|'([^']*)')/.exec(rest);
	if (quoted) return quoted[1] ?? quoted[2] ?? '';
	return rest.split(/\s+/)[0] ?? '';
}

describe('命令通道 URL 文件系统：--opt=URL 值改写', () => {
	let fixture: UrlShellFixture;

	beforeEach(async () => {
		fixture = await createUrlShellFixture();
	});

	afterEach(async () => {
		await fixture.dispose();
	});

	it('--include=local://…：值部分改写为宿主路径，前缀保留', async () => {
		const session = fixture.makeSession();
		const prepared = await session.prepareCommand('cat --include=local://docs/a.md');
		expect(prepared.rewritten).toBe(true);
		expect(prepared.command).toMatch(/^cat --include=/);
		expect(optionValueOf(prepared.command, '--include')).toBe(
			path.normalize(path.join(fixture.localRoot, 'docs', 'a.md')),
		);
		await session.dispose();
	});

	it('--opt=URL 值含 glob：单命中展开为宿主路径', async () => {
		const session = fixture.makeSession();
		const prepared = await session.prepareCommand('cat --include=local://docs/nested/*.md');
		expect(prepared.rewritten).toBe(true);
		expect(prepared.command).toMatch(/^cat --include=/);
		expect(optionValueOf(prepared.command, '--include')).toBe(
			path.normalize(path.join(fixture.localRoot, 'docs', 'nested', 'deep.md')),
		);
		await session.dispose();
	});

	it('同一条命令多个 --opt=URL：逐个改写', async () => {
		const session = fixture.makeSession();
		const prepared = await session.prepareCommand(
			'cat --a=local://hello.txt --b=local://docs/a.md',
		);
		expect(prepared.rewritten).toBe(true);
		expect(prepared.command).toMatch(/^cat --a=.* --b=/);
		expect(optionValueOf(prepared.command, '--a')).toBe(
			path.normalize(path.join(fixture.localRoot, 'hello.txt')),
		);
		expect(optionValueOf(prepared.command, '--b')).toBe(
			path.normalize(path.join(fixture.localRoot, 'docs', 'a.md')),
		);
		await session.dispose();
	});

	it('引号包裹的 --opt=URL：值仍改写且路径安全嵌入', async () => {
		const session = fixture.makeSession();
		const prepared = await session.prepareCommand('cat "--include=local://hello.txt"');
		expect(prepared.rewritten).toBe(true);
		expect(prepared.command).toMatch(/^cat --include=/);
		expect(optionValueOf(prepared.command, '--include')).toBe(
			path.normalize(path.join(fixture.localRoot, 'hello.txt')),
		);
		await session.dispose();
	});

	it('--opt=非 URL 值：整词保持原样（rewritten=false）', async () => {
		const session = fixture.makeSession();
		const prepared = await session.prepareCommand('cat --include=plain.txt');
		expect(prepared.rewritten).toBe(false);
		expect(prepared.command).toBe('cat --include=plain.txt');
		await session.dispose();
	});

	it('cd 目标位的 --opt=URL：不按 cd 目录解析也不改写', async () => {
		const session = fixture.makeSession();
		const prepared = await session.prepareCommand('cd --dir=local://docs');
		expect(prepared.rewritten).toBe(false);
		expect(prepared.command).toBe('cd --dir=local://docs');
		await session.dispose();
	});

	it('重定向目标位的 --opt=URL：不改写（保持重定向语义不被误改）', async () => {
		const session = fixture.makeSession();
		const prepared = await session.prepareCommand('echo hi > --out=local://hello.txt');
		expect(prepared.rewritten).toBe(false);
		expect(prepared.command).toBe('echo hi > --out=local://hello.txt');
		await session.dispose();
	});
});
