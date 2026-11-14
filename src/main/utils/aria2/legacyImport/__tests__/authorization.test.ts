import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { authorizeLegacyPath } from '../authorization';

describe('旧版迁移路径授权', () => {
  let base = '';
  let root = '';
  let outside = '';

  beforeEach(async () => {
    base = await mkdtemp(path.join(os.tmpdir(), 'legacy-authorize-'));
    root = path.join(base, 'root');
    outside = path.join(base, 'outside');
    await mkdir(root, { recursive: true });
    await mkdir(outside, { recursive: true });
  });

  afterEach(async () => {
    await rm(base, { recursive: true, force: true });
  });

  it('允许授权目录内路径', async () => {
    const target = path.join(root, 'a.bin');
    await writeFile(target, 'payload');
    const authorized = await authorizeLegacyPath({
      candidate: target,
      roots: [root],
    });
    expect(authorized.path).toBe(target);
    expect(authorized.root).toBe(root);
  });

  it('拒绝目录外路径', async () => {
    const target = path.join(outside, 'a.bin');
    await writeFile(target, 'payload');
    await expect(
      authorizeLegacyPath({ candidate: target, roots: [root] }),
    ).rejects.toThrow('legacyImport.errors.unsafePath');
  });

  it('允许缺失路径但拒绝相对路径', async () => {
    const missing = path.join(root, 'future.bin');
    const authorized = await authorizeLegacyPath({
      candidate: missing,
      roots: [root],
      allowMissing: true,
    });
    expect(authorized.path).toBe(missing);
    await expect(
      authorizeLegacyPath({ candidate: 'future.bin', roots: [root] }),
    ).rejects.toThrow('legacyImport.errors.unsafePath');
    await expect(
      authorizeLegacyPath({
        candidate: path.join(root, '..', 'outside', 'a.bin'),
        roots: [root],
        allowMissing: true,
      }),
    ).rejects.toThrow('legacyImport.errors.unsafePath');
  });

  it('拒绝符号链接逃逸', async () => {
    const link = path.join(root, 'link');
    try {
      await symlink(outside, link, 'dir');
    } catch {
      return;
    }
    await expect(
      authorizeLegacyPath({
        candidate: path.join(link, 'a.bin'),
        roots: [root],
        allowMissing: true,
      }),
    ).rejects.toThrow('legacyImport.errors.unsafePath');
  });
});
