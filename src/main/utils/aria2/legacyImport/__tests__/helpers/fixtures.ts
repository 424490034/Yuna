import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { encodeBencode } from '../../../../torrent/bencode';

/** 测试 profile 句柄 */
export interface TestProfile {
  /** profile 根目录 */
  root: string;
  /** 默认下载目录 */
  downloadDir: string;
  /** 清理函数 */
  cleanup: () => Promise<void>;
  /** 写入文件 */
  write: (name: string, content: string | Uint8Array) => Promise<void>;
}

/**
 * 创建测试 profile
 * @param options 选项
 * @returns profile 句柄
 */
export const createTestProfile = async (options?: {
  session?: string;
  user?: Record<string, unknown>;
  system?: Record<string, unknown>;
}): Promise<TestProfile> => {
  const base = await mkdtemp(path.join(os.tmpdir(), 'legacy-import-'));
  const root = path.join(base, 'profile');
  const downloadDir = path.join(base, 'downloads');
  await mkdir(root, { recursive: true });
  await mkdir(downloadDir, { recursive: true });
  const user = options?.user ?? {
    theme: 'light',
    locale: 'zh-CN',
    'auto-resume-all': true,
  };
  const system = options?.system ?? {
    dir: downloadDir,
  };
  await writeFile(
    path.join(root, 'user.json'),
    JSON.stringify(user),
    'utf8',
  );
  await writeFile(
    path.join(root, 'system.json'),
    JSON.stringify(system),
    'utf8',
  );
  await writeFile(
    path.join(root, 'download.session'),
    options?.session ?? '',
    'utf8',
  );
  return {
    root,
    downloadDir,
    cleanup: async () => {
      await rm(base, { recursive: true, force: true });
    },
    write: async (name, content) => {
      const filename = path.join(root, name);
      await mkdir(path.dirname(filename), { recursive: true });
      await writeFile(filename, content);
    },
  };
};

/**
 * 创建单文件种子字节
 * @param name 文件名
 * @param uri Tracker 地址
 * @returns 种子字节
 */
export const createSingleFileTorrent = (
  name = 'movie.bin',
  uri = 'http://tracker.example/announce',
): Buffer =>
  encodeBencode({
    announce: uri,
    'announce-list': [[uri]],
    info: {
      name,
      'piece length': 16384,
      pieces: Buffer.alloc(20),
      length: 1234,
    },
  });

/**
 * 创建多文件种子字节
 * @param name 根目录名
 * @param uri Tracker 地址
 * @returns 种子字节
 */
export const createMultiFileTorrent = (
  name = 'folder',
  uri = 'http://tracker.example/announce',
): Buffer =>
  encodeBencode({
    announce: uri,
    info: {
      name,
      'piece length': 16384,
      pieces: Buffer.alloc(40),
      files: [
        { length: 10, path: ['a.txt'] },
        { length: 20, path: ['b.txt'] },
      ],
    },
  });
