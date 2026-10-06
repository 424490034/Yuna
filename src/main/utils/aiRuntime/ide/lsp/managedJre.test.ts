/**
 * @jest-environment node
 */
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
	adoptiumArch,
	adoptiumOs,
	javaExecutableRelativePath,
	jreArchiveKind,
	jreDownloadUrl,
	jrePlatformKey,
	resolveJavaExecutable,
} from './managedJre';

describe('平台映射', () => {
	it('平台 → Adoptium OS 标识', () => {
		expect(adoptiumOs('win32')).toBe('windows');
		expect(adoptiumOs('darwin')).toBe('mac');
		expect(adoptiumOs('linux')).toBe('linux');
	});

	it('架构 → Adoptium 架构标识', () => {
		expect(adoptiumArch('arm64')).toBe('aarch64');
		expect(adoptiumArch('x64')).toBe('x64');
	});

	it('归档形态：Windows 为 zip，其余为 tar.gz', () => {
		expect(jreArchiveKind('win32')).toBe('zip');
		expect(jreArchiveKind('darwin')).toBe('tar.gz');
		expect(jreArchiveKind('linux')).toBe('tar.gz');
	});

	it('平台键由平台与架构拼成', () => {
		expect(jrePlatformKey('win32', 'x64')).toBe('win32-x64');
	});
});

describe('jreDownloadUrl', () => {
	it('指向 Adoptium 官方 API 且含平台与架构', () => {
		const url = jreDownloadUrl('win32', 'x64');
		expect(url).toContain('https://api.adoptium.net/v3/binary/latest/21/ga/windows/x64/jre/');
		expect(jreDownloadUrl('darwin', 'arm64')).toContain('/mac/aarch64/jre/');
	});
});

describe('resolveJavaExecutable', () => {
	let workDir = '';

	beforeEach(async () => {
		workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'lsp-jre-'));
	});

	afterEach(async () => {
		await fsp.rm(workDir, { recursive: true, force: true });
	});

	it('可执行文件存在时返回绝对路径', async () => {
		const binDir = path.join(workDir, 'bin');
		await fsp.mkdir(binDir, { recursive: true });
		await fsp.writeFile(path.join(binDir, 'java.exe'), '', 'utf-8');
		expect(resolveJavaExecutable(workDir, 'win32')).toBe(path.join(binDir, 'java.exe'));
	});

	it('不存在时返回 null（不回落系统 PATH）', () => {
		expect(resolveJavaExecutable(workDir, 'linux')).toBeNull();
	});

	it('非 Windows 平台查找 bin/java', () => {
		expect(javaExecutableRelativePath('linux')).toBe(path.join('bin', 'java'));
		expect(javaExecutableRelativePath('win32')).toBe(path.join('bin', 'java.exe'));
	});
});
