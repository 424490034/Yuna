/** @jest-environment node */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { saveTorrentFile } from '../save';

describe('saveTorrentFile', () => {
  // 写入用户选择的目标文件
  it('保存种子文件', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'yuna-save-'));
    try {
      const source = path.join(root, 'source');
      const target = path.join(root, 'source.torrent');
      await writeFile(source, 'source');
      const saved = await saveTorrentFile({
        bytes: Buffer.from('torrent-bytes'),
        sourcePath: source,
        directory: false,
        targetPath: target,
      });
      expect(saved).toBe(target);
      await expect(readFile(target, 'utf8')).resolves.toBe('torrent-bytes');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  // 禁止写入来源目录内部
  it('拒绝写入来源目录', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'yuna-save-'));
    try {
      await expect(
        saveTorrentFile({
          bytes: Buffer.from('x'),
          sourcePath: root,
          directory: true,
          targetPath: path.join(root, 'out.torrent'),
        }),
      ).rejects.toThrow('不能把种子文件保存到来源目录内');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  // 禁止覆盖单文件来源
  it('拒绝覆盖来源文件', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'yuna-save-'));
    try {
      const source = path.join(root, 'source.bin');
      await writeFile(source, 'source');
      await expect(
        saveTorrentFile({
          bytes: Buffer.from('x'),
          sourcePath: source,
          directory: false,
          targetPath: source,
        }),
      ).rejects.toThrow('不能覆盖种子来源文件');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
