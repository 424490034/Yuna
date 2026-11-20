/**
 * @jest-environment node
 */
// info 项目标记扫描涉及真实文件系统，使用 node 环境
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listCargoManifests, sameManifestSet } from './lspProjectMarkers';

/** 创建临时目录 */
function makeTempDir(): string {
	return fs.mkdtempSync(path.join(os.tmpdir(), 'lsp-markers-'));
}

describe('listCargoManifests', () => {
	it('递归扫描 Cargo.toml 并跳过依赖与构建目录', async () => {
		const root = makeTempDir();
		try {
			fs.writeFileSync(path.join(root, 'Cargo.toml'), '');
			fs.mkdirSync(path.join(root, 'crates', 'a'), { recursive: true });
			fs.writeFileSync(path.join(root, 'crates', 'a', 'Cargo.toml'), '');
			for (const skipped of ['target', 'node_modules', '.git']) {
				fs.mkdirSync(path.join(root, skipped), { recursive: true });
				fs.writeFileSync(path.join(root, skipped, 'Cargo.toml'), '');
			}
			const manifests = await listCargoManifests(root);
			expect(manifests.map((item) => path.relative(root, item).replace(/\\/g, '/'))).toEqual([
				'Cargo.toml',
				'crates/a/Cargo.toml',
			]);
		} finally {
			fs.rmSync(root, { recursive: true, force: true });
		}
	});

	it('目录不可读时返回空数组而不是抛错', async () => {
		await expect(listCargoManifests(path.join(os.tmpdir(), 'lsp-missing-xyz'))).resolves.toEqual([]);
	});
});

describe('sameManifestSet', () => {
	it('忽略顺序比较集合内容', () => {
		expect(sameManifestSet(['b', 'a'], ['a', 'b'])).toBe(true);
		expect(sameManifestSet(['a'], ['a', 'b'])).toBe(false);
	});
});
