/**
 * @jest-environment node
 */
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { checkDiskSpace, parseChecksumText, sha256OfFile, verifyChecksum } from './lspDownload';

describe('parseChecksumText', () => {
	it('从官方校验文件中取摘要', () => {
		const hex = 'a'.repeat(64);
		expect(parseChecksumText(`${hex}  jdt-language-server.tar.gz\n`)).toBe(hex);
	});

	it('无 64 位十六进制串时返回 null', () => {
		expect(parseChecksumText('not a checksum')).toBeNull();
		expect(parseChecksumText('')).toBeNull();
	});
});

describe('sha256OfFile / verifyChecksum', () => {
	let workDir = '';
	let filePath = '';

	beforeEach(async () => {
		workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'lsp-download-'));
		filePath = path.join(workDir, 'payload.bin');
		await fsp.writeFile(filePath, 'hello', 'utf-8');
	});

	afterEach(async () => {
		await fsp.rm(workDir, { recursive: true, force: true });
	});

	it('摘要与小写十六进制一致（已知向量）', async () => {
		// info "hello" 的 SHA-256
		await expect(sha256OfFile(filePath)).resolves.toBe(
			'2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824'
		);
	});

	it('摘要一致时校验通过（大小写不敏感）', async () => {
		const expected = await sha256OfFile(filePath);
		await expect(verifyChecksum(filePath, expected.toUpperCase())).resolves.toBeUndefined();
	});

	it('摘要不一致时抛错并带出两侧值', async () => {
		await expect(verifyChecksum(filePath, 'f'.repeat(64))).rejects.toThrow(/完整性校验失败/);
	});
});

describe('checkDiskSpace', () => {
	let workDir = '';

	beforeEach(async () => {
		workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'lsp-disk-'));
	});

	afterEach(async () => {
		await fsp.rm(workDir, { recursive: true, force: true });
	});

	it('需求为 0 时通过并给出可用空间', async () => {
		const result = await checkDiskSpace(workDir, 0);
		expect(result.ok).toBe(true);
		expect(result.available).toBeGreaterThan(0);
	});

	it('需求超过可用空间时拦截并给出说明', async () => {
		const result = await checkDiskSpace(workDir, Number.MAX_SAFE_INTEGER / 2);
		expect(result.ok).toBe(false);
		expect(result.reason).toContain('磁盘可用空间不足');
	});
});
