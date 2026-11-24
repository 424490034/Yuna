/**
 * @jest-environment node
 */
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { create } from 'tar';
import { collapseSingleRootDir, extractTarGz, extractZip, isSafeArchiveEntry } from './lspArchive';

describe('isSafeArchiveEntry', () => {
	it('接受普通相对路径与子目录', () => {
		expect(isSafeArchiveEntry('package/lib/cli.mjs')).toBe(true);
		expect(isSafeArchiveEntry('config_win/settings.json')).toBe(true);
	});

	it('拒绝绝对路径、盘符路径与路径穿越', () => {
		expect(isSafeArchiveEntry('/etc/passwd')).toBe(false);
		expect(isSafeArchiveEntry('C:/Windows/system32')).toBe(false);
		expect(isSafeArchiveEntry('../outside.txt')).toBe(false);
		expect(isSafeArchiveEntry('a/../../b.txt')).toBe(false);
		expect(isSafeArchiveEntry('a\\..\\b.txt')).toBe(false);
	});

	it('拒绝空名与含空字节的名', () => {
		expect(isSafeArchiveEntry('')).toBe(false);
		expect(isSafeArchiveEntry('a\0b')).toBe(false);
	});
});

describe('extractTarGz', () => {
	let workDir = '';

	beforeEach(async () => {
		workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'lsp-archive-'));
	});

	afterEach(async () => {
		await fsp.rm(workDir, { recursive: true, force: true });
	});

	it('保留顶层目录时不剥离', async () => {
		const src = path.join(workDir, 'src');
		await fsp.mkdir(path.join(src, 'pkg'), { recursive: true });
		await fsp.writeFile(path.join(src, 'pkg', 'a.txt'), 'hello', 'utf-8');
		const archive = path.join(workDir, 'a.tar.gz');
		await create({ gzip: true, file: archive, cwd: src }, ['pkg']);
		const dest = path.join(workDir, 'out');
		await extractTarGz(archive, dest, false);
		await expect(fsp.readFile(path.join(dest, 'pkg', 'a.txt'), 'utf-8')).resolves.toBe('hello');
	});

	it('stripRoot 为真时剥离唯一顶层目录', async () => {
		const src = path.join(workDir, 'src2');
		await fsp.mkdir(path.join(src, 'package', 'lib'), { recursive: true });
		await fsp.writeFile(path.join(src, 'package', 'lib', 'cli.mjs'), 'x', 'utf-8');
		const archive = path.join(workDir, 'b.tar.gz');
		await create({ gzip: true, file: archive, cwd: src }, ['package']);
		const dest = path.join(workDir, 'out2');
		await extractTarGz(archive, dest, true);
		await expect(fsp.readFile(path.join(dest, 'lib', 'cli.mjs'), 'utf-8')).resolves.toBe('x');
	});
});

describe('extractZip 流式解包', () => {
	let workDir = '';

	beforeEach(async () => {
		workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'lsp-zip-stream-'));
	});

	afterEach(async () => {
		await fsp.rm(workDir, { recursive: true, force: true });
	});

	it('大条目流式落盘且内容完整', async () => {
		const payload = Buffer.alloc(2 * 1024 * 1024, 9);
		const zip = new JSZip();
		zip.file('package/lib/big.bin', payload);
		const archive = path.join(workDir, 'large.zip');
		await fsp.writeFile(archive, await zip.generateAsync({ type: 'nodebuffer' }));
		const dest = path.join(workDir, 'out');

		await extractZip(archive, dest, true);

		const written = await fsp.readFile(path.join(dest, 'lib', 'big.bin'));
		expect(written.length).toBe(payload.length);
		expect(written.equals(payload)).toBe(true);
	});

	it('拒绝路径穿越条目', async () => {
		const zip = new JSZip();
		zip.file('../escape.txt', 'evil');
		const archive = path.join(workDir, 'traversal.zip');
		await fsp.writeFile(archive, await zip.generateAsync({ type: 'nodebuffer' }));

		await expect(extractZip(archive, path.join(workDir, 'out2'))).rejects.toThrow();
		await expect(fsp.access(path.join(workDir, 'escape.txt'))).rejects.toThrow();
	});
});

describe('collapseSingleRootDir', () => {
	let workDir = '';

	beforeEach(async () => {
		workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'lsp-collapse-'));
	});

	afterEach(async () => {
		await fsp.rm(workDir, { recursive: true, force: true });
	});

	it('仅有一个子目录时把内容上移并删除原目录', async () => {
		const root = path.join(workDir, 'jdk-21.0.5+11-jre');
		await fsp.mkdir(path.join(root, 'bin'), { recursive: true });
		await fsp.writeFile(path.join(root, 'bin', 'java.exe'), '', 'utf-8');
		await expect(collapseSingleRootDir(workDir)).resolves.toBe(true);
		expect(await fsp.readdir(workDir)).toEqual(['bin']);
	});

	it('多个顶层条目或顶层为文件时不折叠', async () => {
		await fsp.writeFile(path.join(workDir, 'a.txt'), '', 'utf-8');
		await expect(collapseSingleRootDir(workDir)).resolves.toBe(false);
		await fsp.mkdir(path.join(workDir, 'dir1'), { recursive: true });
		await expect(collapseSingleRootDir(workDir)).resolves.toBe(false);
		expect(await fsp.readdir(workDir)).toEqual(expect.arrayContaining(['a.txt', 'dir1']));
	});
});
