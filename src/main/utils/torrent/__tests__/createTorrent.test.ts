/** @jest-environment node */
import { createHash } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import {
  mkdir,
  mkdtemp,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { encodeBencode, type BencodeValue } from '../bencode';
import { collectSourceFiles, createTorrent } from '../createTorrent';
import { PieceHasher } from '../pieces';
import type { TorrentProgress } from '../types';

/**
 * 创建临时目录
 * @returns 临时目录路径
 */
const createTempDir = () => mkdtemp(path.join(tmpdir(), 'yuna-torrent-'));

describe('collectSourceFiles', () => {
  // 递归收集并稳定排序文件
  it('递归收集文件并稳定排序', async () => {
    const root = await createTempDir();
    try {
      await mkdir(path.join(root, 'sub'));
      await writeFile(path.join(root, 'z.txt'), 'z');
      await writeFile(path.join(root, 'a.txt'), 'a');
      await writeFile(path.join(root, 'sub', 'b.txt'), 'b');
      const snapshot = await collectSourceFiles(root);
      expect(snapshot.directory).toBe(true);
      expect(snapshot.files.map((file) => file.segments.join('/'))).toEqual([
        'a.txt',
        'sub/b.txt',
        'z.txt',
      ]);
      expect(snapshot.totalSize).toBe(3);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  // 符号链接应被拒绝
  it('拒绝符号链接来源', async () => {
    const root = await createTempDir();
    try {
      const target = path.join(root, 'target.txt');
      const link = path.join(root, 'link.txt');
      await writeFile(target, 'data');
      try {
        await symlink(target, link, 'file');
      } catch {
        return;
      }
      await expect(collectSourceFiles(link)).rejects.toThrow('符号链接');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe('createTorrent', () => {
  // 目录来源生成稳定的 info hash 与文件清单
  it('创建目录种子并计算 info hash', async () => {
    const root = await createTempDir();
    try {
      await mkdir(path.join(root, 'sub'));
      await writeFile(path.join(root, 'z.txt'), 'zz');
      await writeFile(path.join(root, 'a.txt'), 'aa');
      await writeFile(path.join(root, 'sub', 'b.txt'), 'bb');
      const pieceLength = 16 * 1024;
      const progress: TorrentProgress[] = [];
      const result = await createTorrent(
        { sourcePath: root, pieceLength, private: false },
        { onProgress: (value) => progress.push(value) },
      );
      const hasher = new PieceHasher(pieceLength, 1);
      hasher.update(Buffer.from('aabbzz'));
      const info: Record<string, BencodeValue> = {
        name: path.basename(root),
        'piece length': pieceLength,
        pieces: hasher.finish(),
        files: [
          { length: 2, path: ['a.txt'] },
          { length: 2, path: ['sub', 'b.txt'] },
          { length: 2, path: ['z.txt'] },
        ],
      };
      expect(result.infoHash).toBe(
        createHash('sha1').update(encodeBencode(info)).digest('hex'),
      );
      expect(result.directory).toBe(true);
      expect(result.fileCount).toBe(3);
      expect(result.totalSize).toBe(6);
      expect(result.pieceCount).toBe(1);
      expect(progress.at(-1)?.processed).toBe(6);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  // 单文件来源写入 length 而非 files
  it('创建单文件种子', async () => {
    const root = await createTempDir();
    try {
      const file = path.join(root, 'single.bin');
      await writeFile(file, 'content');
      const result = await createTorrent({
        sourcePath: file,
        sourceKind: 'file',
        pieceLength: 16 * 1024,
      });
      expect(result.directory).toBe(false);
      expect(result.name).toBe('single.bin');
      expect(result.totalSize).toBe(7);
      expect(result.fileCount).toBe(1);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  // 私有种子必须有 Tracker
  it('拒绝缺少 Tracker 的私有种子', async () => {
    const root = await createTempDir();
    try {
      await writeFile(path.join(root, 'a.txt'), 'a');
      await expect(
        createTorrent({ sourcePath: root, private: true }),
      ).rejects.toThrow('至少需要一个 Tracker');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  // 哈希期间源文件变化应失败
  it('检测哈希期间的源文件变化', async () => {
    const root = await createTempDir();
    try {
      const file = path.join(root, 'large.bin');
      await writeFile(file, Buffer.alloc(2 * 1024 * 1024, 1));
      let changed = false;
      await expect(
        createTorrent(
          { sourcePath: file, pieceLength: 16 * 1024 },
          {
            onProgress: (value) => {
              if (!changed && value.processed > 0) {
                changed = true;
                appendFileSync(file, Buffer.from([2]));
              }
            },
          },
        ),
      ).rejects.toThrow('源文件在创建过程中发生变化');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
