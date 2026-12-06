import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { parseInternalUrl } from './ideUrlParseCore';
import { getIdeYunaSettingsStore } from './ideYunaSettingsStore';
import { StoreStorageKey } from '../../../../consts';
import {
	buildFileOpArgs,
	buildVaultOpArgs,
	IdeVaultUrlHandler,
	parseVaultUrl,
	resetVaultStateForTests,
	setObsidianBinaryForTests,
	setVaultDirectoryForTests,
	setActiveVaultPathForTests,
} from './ideVaultUrlCore';

/** 打开 vault 设置（生产写入路径：IDE_YUNA_SETTINGS_STORE.agent） */
function setVaultEnabled(enabled: boolean): void {
	getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, {
		agent: { vaultTools: enabled },
	});
}

describe('parseVaultUrl 六类分派', () => {
	it('list-vaults / vault-info / fs-dir / fs-file', () => {
		expect(parseVaultUrl('vault://')).toMatchObject({ kind: 'list-vaults' });
		expect(parseVaultUrl('vault://notes')).toMatchObject({ kind: 'vault-info', ref: { vault: 'notes' } });
		expect(parseVaultUrl('vault://_/')).toMatchObject({ kind: 'fs-dir', ref: { active: true } });
		expect(parseVaultUrl('vault://notes/dir/')).toMatchObject({ kind: 'fs-dir', relativePath: 'dir' });
		expect(parseVaultUrl('vault://notes/dir/note.md')).toMatchObject({ kind: 'fs-file', relativePath: 'dir/note.md' });
	});

	it('file-op / vault-op 分派与不支持 op 拒绝', () => {
		expect(parseVaultUrl('vault://notes/dir/note.md?op=outline')).toMatchObject({ kind: 'file-op', op: 'outline' });
		expect(parseVaultUrl('vault://_?op=search&q=kw')).toMatchObject({ kind: 'vault-op', op: 'search' });
		expect(() => parseVaultUrl('vault://notes/x.md?op=nope')).toThrow(/Unsupported vault:\/\/ file op/);
		expect(() => parseVaultUrl('vault://_?op=nope')).toThrow(/Unsupported vault:\/\/ vault op/);
	});

	it('路径遍历拒绝', () => {
		expect(() => parseVaultUrl('vault://notes/../secret.md')).toThrow(/Path traversal/);
	});
});

describe('vault:// handler', () => {
	afterEach(() => {
		resetVaultStateForTests();
		setVaultEnabled(false);
	});

	it('spec：file backing + lines 选择器 + 可变 + via file write', () => {
		const handler = new IdeVaultUrlHandler();
		expect(handler.spec.backing).toBe('file');
		expect(handler.spec.selectors).toBe('lines');
		expect(handler.spec.immutable).toBe(false);
		expect(handler.spec.write?.via).toBe('file');
		expect(handler.spec.write?.scope).toBe('workspace');
		expect(handler.spec.write?.payload).toBe('text');
	});

	it('门禁：设置关闭时 resolve 拒绝、promptDoc 不广告', async () => {
		setVaultEnabled(false);
		setObsidianBinaryForTests('obsidian');
		const handler = new IdeVaultUrlHandler();
		await expect(handler.resolve(parseInternalUrl('vault://'))).rejects.toThrow(/disabled/);
		expect(handler.promptDoc()).toBeUndefined();
	});

	it('门禁：CLI 缺失时 promptDoc 不广告、resolve 报二进制错误', async () => {
		setVaultEnabled(true);
		setObsidianBinaryForTests(null);
		const handler = new IdeVaultUrlHandler();
		expect(handler.promptDoc()).toBeUndefined();
		await expect(handler.resolve(parseInternalUrl('vault://'))).rejects.toThrow(/Obsidian CLI binary not found/);
	});

	it('promptDoc：设置开启 + CLI 可用时广告', async () => {
		setVaultEnabled(true);
		setObsidianBinaryForTests('obsidian');
		const handler = new IdeVaultUrlHandler();
		expect(handler.promptDoc()).toContain('vault://');
	});

	it('list-vaults：临时目录注入 + markdown 链接', async () => {
		setVaultEnabled(true);
		setObsidianBinaryForTests(null);
		const handler = new IdeVaultUrlHandler();
		const root = await fs.mkdtemp(path.join(os.tmpdir(), 'vault-root-'));
		const vaults = new Map([['notes', root]]);
		// info 库目录经内部缓存注入（跳过 CLI）
		setVaultDirectoryForTests(vaults);
		try {
			// info 二进制缺失时不走 CLI 路径：目录缓存命中即可解析
			const resource = await handler.resolve(parseInternalUrl('vault://'));
			expect(resource.content).toContain('[notes](vault://notes/)');
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});

	it('fs-dir 列表 + fs-file 读取（真实临时库）', async () => {
		setVaultEnabled(true);
		setObsidianBinaryForTests(null);
		const root = await fs.mkdtemp(path.join(os.tmpdir(), 'vault-root-'));
		await fs.mkdir(path.join(root, 'dir'));
		await fs.writeFile(path.join(root, 'dir', 'note.md'), '# Hello', 'utf8');
		setActiveVaultPathForTests(root);
		const handler = new IdeVaultUrlHandler();
		try {
			const dir = await handler.resolve(parseInternalUrl('vault://_/dir/'));
			expect(dir.content).toContain('[note.md](vault://_/dir/note.md)');
			const file = await handler.resolve(parseInternalUrl('vault://_/dir/note.md'));
			expect(file.content).toBe('# Hello');
			expect(file.contentType).toBe('text/markdown');
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});

	it('locate：读定位 + create 写目标定位 + 目录拒写', async () => {
		setVaultEnabled(true);
		setObsidianBinaryForTests(null);
		const root = await fs.mkdtemp(path.join(os.tmpdir(), 'vault-root-'));
		await fs.mkdir(path.join(root, 'dir'));
		await fs.writeFile(path.join(root, 'dir', 'note.md'), 'x', 'utf8');
		setActiveVaultPathForTests(root);
		const handler = new IdeVaultUrlHandler();
		try {
			const located = await handler.locate(parseInternalUrl('vault://_/dir/note.md'));
			expect(located).toBe(await fs.realpath(path.join(root, 'dir', 'note.md')));
			const created = await handler.locate(parseInternalUrl('vault://_/dir/new.md'), undefined, { create: true });
			expect(created).toBe(path.join(await fs.realpath(root), 'dir', 'new.md'));
			await expect(
				handler.locate(parseInternalUrl('vault://_/dir/'), undefined, { create: true }),
			).rejects.toThrow(/must resolve to a file/);
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});

	it('fs 逃逸包裹校验：symlink 逃出根时 locate 拒绝', async () => {
		setVaultEnabled(true);
		setObsidianBinaryForTests(null);
		const root = await fs.mkdtemp(path.join(os.tmpdir(), 'vault-root-'));
		const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'vault-outside-'));
		await fs.writeFile(path.join(outside, 'secret.md'), 'secret', 'utf8');
		try {
			await fs.symlink(outside, path.join(root, 'link'), 'dir');
		} catch {
			// info 无 symlink 权限时跳过该用例
			await fs.rm(root, { recursive: true, force: true });
			await fs.rm(outside, { recursive: true, force: true });
			return;
		}
		setActiveVaultPathForTests(root);
		const handler = new IdeVaultUrlHandler();
		try {
			await expect(handler.locate(parseInternalUrl('vault://_/link/secret.md'))).rejects.toThrow(/escapes vault root/);
		} finally {
			await fs.rm(root, { recursive: true, force: true });
			await fs.rm(outside, { recursive: true, force: true });
		}
	});

	it('未知库：报错列出可用库', async () => {
		setVaultEnabled(true);
		setObsidianBinaryForTests(null);
		const root = await fs.mkdtemp(path.join(os.tmpdir(), 'vault-root-'));
		setVaultDirectoryForTests(new Map([['notes', root]]));
		const handler = new IdeVaultUrlHandler();
		try {
			await expect(handler.resolve(parseInternalUrl('vault://missing/'))).rejects.toThrow(/Unknown Obsidian vault: missing/);
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});
});

describe('vault:// op 矩阵补全', () => {
	it('file-op：history 与 base（base 需 view=）', () => {
		expect(parseVaultUrl('vault://notes/a.md?op=history')).toMatchObject({ kind: 'file-op', op: 'history' });
		expect(parseVaultUrl('vault://notes/a.md?op=base&view=grid')).toMatchObject({ kind: 'file-op', op: 'base' });
		// info 参数必需校验在 CLI 组装期（buildFileOpArgs）抛出
		const baseNoView = parseVaultUrl('vault://notes/a.md?op=base');
		if (baseNoView.kind !== 'file-op') throw new Error('expected file-op');
		expect(() => buildFileOpArgs(baseNoView)).toThrow(/requires 'view'/);
	});

	it('vault-op：bases/bookmarks/templates/aliases/properties/property 全部可分派', () => {
		for (const op of ['bases', 'bookmarks', 'templates', 'aliases', 'properties']) {
			expect(parseVaultUrl(`vault://_?op=${op}`)).toMatchObject({ kind: 'vault-op', op });
		}
		expect(parseVaultUrl('vault://_?op=property&name=status&path=a.md')).toMatchObject({ kind: 'vault-op', op: 'property' });
		const propertyNoPath = parseVaultUrl('vault://_?op=property&name=only');
		if (propertyNoPath.kind !== 'vault-op') throw new Error('expected vault-op');
		expect(() => buildVaultOpArgs(propertyNoPath)).toThrow(/requires 'path'/);
	});

	it('vault-op search：case 参数透传；未知 op 显式 Unsupported（不静默）', () => {
		const search = parseVaultUrl('vault://_?op=search&q=kw&case=1');
		expect(search).toMatchObject({ kind: 'vault-op', op: 'search' });
		if (search.kind !== 'vault-op') throw new Error('expected vault-op');
		expect(search.params.has('case')).toBe(true);
		expect(() => parseVaultUrl('vault://_?op=totally-unknown')).toThrow(/Unsupported vault:\/\/ vault op: totally-unknown/);
	});
});
