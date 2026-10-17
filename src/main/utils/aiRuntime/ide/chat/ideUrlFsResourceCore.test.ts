import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import {
	buildDirectoryResource,
	contentTypeForPath,
	containedRealPath,
	ensureCreatableWithinRoot,
	ensureWithinRoot,
	formatDirectoryListing,
	UrlContainmentError,
	validateRelativePath,
} from './ideUrlFsResourceCore';

/** 探测当前环境是否具备文件 symlink 创建权限（Windows 无开发者模式时 EPERM） */
async function canSymlinkFile(dir: string): Promise<boolean> {
	try {
		const probeTarget = path.join(dir, 'symlink-probe-target.txt');
		await fs.writeFile(probeTarget, 'x', 'utf8');
		const probe = path.join(dir, 'symlink-probe-file');
		await fs.symlink(probeTarget, probe, 'file');
		await fs.unlink(probe);
		return true;
	} catch {
		return false;
	}
}

/** 探测当前环境是否具备目录 symlink 创建权限（Windows 无开发者模式时 EPERM） */
async function canSymlinkDir(dir: string): Promise<boolean> {
	try {
		const probe = path.join(dir, 'symlink-probe-dir');
		await fs.symlink(dir, probe, 'dir');
		await fs.rm(probe, { recursive: true, force: true });
		return true;
	} catch {
		return false;
	}
}

/** 创建临时工作目录（每用例独立，避免相互污染） */
async function makeTmpDir(): Promise<string> {
	return fs.mkdtemp(path.join(os.tmpdir(), 'yuna-urlfs-'));
}

describe('内部 URL 文件资源安全', () => {
	it('contentTypeForPath：markdown/json/plain 推断', () => {
		expect(contentTypeForPath('a/b.md')).toBe('text/markdown');
		expect(contentTypeForPath('a/b.mdx')).toBe('text/markdown');
		expect(contentTypeForPath('a/b.json')).toBe('application/json');
		expect(contentTypeForPath('a/b.txt')).toBe('text/plain');
	});

	it('validateRelativePath：绝对路径与 .. 遍历拒绝', () => {
		expect(() => validateRelativePath('/etc/passwd', 'skill')).toThrow(/Absolute paths/);
		expect(() => validateRelativePath('../../etc', 'skill')).toThrow(/traversal/);
		expect(() => validateRelativePath('a/../../b', 'skill')).toThrow(/traversal/);
		expect(() => validateRelativePath('a/b.md', 'skill')).not.toThrow();
	});

	it('ensureWithinRoot：根内放行，根外抛 UrlContainmentError', () => {
		const root = path.resolve('/fake-root');
		expect(() => ensureWithinRoot(path.join(root, 'a.md'), root, 'skill')).not.toThrow();
		expect(() => ensureWithinRoot(root, root, 'skill')).not.toThrow();
		expect(() => ensureWithinRoot(path.resolve('/other/a.md'), root, 'skill', 'skill://other/a.md')).toThrow(
			UrlContainmentError,
		);
	});

	it('containedRealPath：现存文件返回真实路径；不存在返回 undefined；symlink 逃逸拒绝', async () => {
		const root = await makeTmpDir();
		try {
			const realRoot = await fs.realpath(root);
			const file = path.join(root, 'note.md');
			await fs.writeFile(file, 'hello', 'utf8');
			const resolved = await containedRealPath(file, realRoot, 'skill', 'skill://x/note.md');
			expect(resolved).toBe(await fs.realpath(file));
			const missing = await containedRealPath(path.join(root, 'nope.md'), realRoot, 'skill', 'skill://x/nope.md');
			expect(missing).toBeUndefined();
			// info symlink 指向根外：三层包裹校验必须拒绝（无 symlink 权限环境跳过）
			if (await canSymlinkFile(root)) {
				const outside = await makeTmpDir();
				try {
					const link = path.join(root, 'escape.md');
					await fs.symlink(path.join(outside, 'target.md'), link);
					await expect(
						containedRealPath(link, realRoot, 'skill', 'skill://x/escape.md'),
					).rejects.toThrow(UrlContainmentError);
				} finally {
					await fs.rm(outside, { recursive: true, force: true });
				}
			}
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});

	it('ensureCreatableWithinRoot：可创建路径放行；悬空 symlink 指向根外拒绝', async () => {
		const root = await makeTmpDir();
		try {
			const realRoot = await fs.realpath(root);
			// info 全新多级路径：词法在根内即可创建
			await expect(
				ensureCreatableWithinRoot(path.join(root, 'a', 'b', 'c.md'), realRoot, 'local', 'local://a/b/c.md'),
			).resolves.toBeUndefined();
			// info 悬空 symlink 祖先：mkdir 会跟随逃逸，必须拒绝（无 symlink 权限环境跳过）
			if (await canSymlinkDir(root)) {
				const outside = await makeTmpDir();
				try {
					const link = path.join(root, 'dangling');
					await fs.symlink(outside, link, 'dir');
					await expect(
						ensureCreatableWithinRoot(path.join(link, 'x.md'), realRoot, 'local', 'local://dangling/x.md'),
					).rejects.toThrow(UrlContainmentError);
				} finally {
					await fs.rm(outside, { recursive: true, force: true });
				}
			}
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});

	it('formatDirectoryListing：目录优先 + 字典序 + 空目录占位', () => {
		const listing = formatDirectoryListing([
			{ name: 'z.txt', isDirectory: false },
			{ name: 'b-dir', isDirectory: true },
			{ name: 'a.txt', isDirectory: false },
		]);
		expect(listing.split('\n')).toEqual(['b-dir/', 'a.txt', 'z.txt']);
		expect(formatDirectoryListing([])).toBe('(empty directory)');
	});

	it('buildDirectoryResource：目录列表资源标记 immutable', async () => {
		const root = await makeTmpDir();
		try {
			await fs.writeFile(path.join(root, 'f.txt'), 'x', 'utf8');
			await fs.mkdir(path.join(root, 'sub'));
			const resource = await buildDirectoryResource('local://root', root);
			expect(resource.immutable).toBe(true);
			expect(resource.contentType).toBe('text/plain');
			expect(resource.content).toContain('sub/');
			expect(resource.content).toContain('f.txt');
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});
});
