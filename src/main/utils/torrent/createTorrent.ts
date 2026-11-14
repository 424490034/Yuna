import { createHash } from 'node:crypto';
import { constants, type Stats } from 'node:fs';
import { lstat, open, opendir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { encodeBencode, type BencodeValue } from './bencode';
import { countPieces, PieceHasher, suggestPieceLength } from './pieces';
import {
  MAX_SOURCE_ENTRIES,
  MAX_TORRENT_FILE_SIZE,
  normalizeTorrentOptions,
  TorrentError,
  type CreateTorrentHooks,
  type CreateTorrentOptions,
  type TorrentBuildResult,
  type TorrentPickedSource,
  type TorrentSourceDirectory,
  type TorrentSourceFile,
  type TorrentSourceKind,
  type TorrentSourceSnapshot,
} from './types';

/**
 * 按 UTF-8 字节序比较路径片段
 * @param left 左侧片段
 * @param right 右侧片段
 * @returns 比较结果
 */
const compareSegments = (left: string[], right: string[]): number => {
  const length = Math.min(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const result = Buffer.compare(
      Buffer.from(left[index], 'utf8'),
      Buffer.from(right[index], 'utf8'),
    );
    if (result !== 0) {
      return result;
    }
  }
  return left.length - right.length;
};

/**
 * 校验路径片段是否可用于种子
 * @param segment 路径片段
 */
const assertRepresentableSegment = (segment: string): void => {
  if (
    !segment ||
    segment === '.' ||
    segment === '..' ||
    segment.includes('\0') ||
    segment.includes('\\')
  ) {
    throw new TorrentError(
      'unrepresentable-path',
      `路径片段无法写入种子: ${segment}`,
    );
  }
};

/**
 * 校验来源快照是否与当前状态一致
 * @param expected 期望状态
 * @param actual 当前状态
 * @returns 是否一致
 */
const unchanged = (expected: Stats, actual: Stats): boolean =>
  actual.isFile() === expected.isFile() &&
  actual.isDirectory() === expected.isDirectory() &&
  expected.dev === actual.dev &&
  expected.ino === actual.ino &&
  expected.size === actual.size &&
  expected.mtimeMs === actual.mtimeMs &&
  expected.ctimeMs === actual.ctimeMs;

/**
 * 校验选中来源是否被替换
 * @param sourcePath 规范化路径
 * @param stat 当前状态
 * @param picked 选中快照
 */
const assertPickedSource = (
  sourcePath: string,
  stat: Stats,
  picked?: TorrentPickedSource,
): void => {
  if (
    picked &&
    (sourcePath !== picked.path ||
      stat.dev !== picked.dev ||
      stat.ino !== picked.ino)
  ) {
    throw new TorrentError('source-changed', '所选来源已被替换');
  }
};

/**
 * 收集来源文件与目录
 * @param source 来源路径
 * @param hooks 创建钩子
 * @param expectedKind 期望来源类型
 * @returns 来源快照
 */
export const collectSourceFiles = async (
  source: string,
  hooks: CreateTorrentHooks = {},
  expectedKind?: TorrentSourceKind,
): Promise<TorrentSourceSnapshot> => {
  const originalStat = await lstat(source);
  if (originalStat.isSymbolicLink()) {
    throw new TorrentError('symbolic-link', '不支持选择符号链接');
  }
  const sourcePath = await realpath(source);
  const base = await lstat(sourcePath);
  assertPickedSource(sourcePath, base, hooks.picked);
  if (expectedKind === 'file' && !base.isFile()) {
    throw new TorrentError('invalid-source', '来源不是普通文件');
  }
  if (expectedKind === 'directory' && !base.isDirectory()) {
    throw new TorrentError('invalid-source', '来源不是目录');
  }
  if (!base.isFile() && !base.isDirectory()) {
    throw new TorrentError('invalid-source', '来源必须是文件或目录');
  }
  const name = path.basename(sourcePath);
  assertRepresentableSegment(name);
  const files: TorrentSourceFile[] = [];
  const directories: TorrentSourceDirectory[] = [];
  let totalSize = 0;
  let visited = 0;

  /**
   * 递归访问来源条目
   * @param absolute 绝对路径
   * @param segments 相对路径片段
   * @param stat 条目状态
   */
  const visit = async (
    absolute: string,
    segments: string[],
    stat: Stats,
  ): Promise<void> => {
    hooks.signal?.throwIfAborted();
    visited += 1;
    if (visited > MAX_SOURCE_ENTRIES) {
      throw new TorrentError('too-many-entries', '来源条目数量超出限制');
    }
    if (stat.isSymbolicLink()) {
      throw new TorrentError('symbolic-link', `来源包含符号链接: ${absolute}`);
    }
    segments.forEach(assertRepresentableSegment);
    if (stat.isDirectory()) {
      directories.push({ absolute, segments, stat });
      const handle = await opendir(absolute);
      for await (const entry of handle) {
        const child = path.join(absolute, entry.name);
        await visit(child, [...segments, entry.name], await lstat(child));
      }
      return;
    }
    if (stat.isFile()) {
      totalSize += stat.size;
      if (!Number.isSafeInteger(totalSize)) {
        throw new TorrentError('source-too-large', '来源大小超出种子限制');
      }
      files.push({ absolute, segments, stat });
      return;
    }
    throw new TorrentError('invalid-source', `不支持的来源类型: ${absolute}`);
  };

  await visit(sourcePath, base.isDirectory() ? [] : [name], base);
  files.sort((left, right) => compareSegments(left.segments, right.segments));
  return {
    name,
    sourcePath,
    directory: base.isDirectory(),
    files,
    directories,
    totalSize,
  };
};

/**
 * 校验来源在哈希过程中未发生变化
 * @param snapshot 来源快照
 * @param signal 取消信号
 */
const assertSnapshotStable = async (
  snapshot: TorrentSourceSnapshot,
  signal?: AbortSignal,
): Promise<void> => {
  for (const file of [...snapshot.files, ...snapshot.directories]) {
    signal?.throwIfAborted();
    try {
      if (
        !unchanged(file.stat, await lstat(file.absolute)) ||
        (await realpath(file.absolute)) !== file.absolute
      ) {
        throw new TorrentError('source-changed', '源文件在创建过程中发生变化');
      }
    } catch (error) {
      if (error instanceof TorrentError) {
        throw error;
      }
      throw new TorrentError('source-changed', '源文件在创建过程中发生变化');
    }
  }
};

/**
 * 创建种子
 * @param options 创建参数
 * @param hooks 创建钩子
 * @returns 种子构建结果
 */
export const createTorrent = async (
  options: CreateTorrentOptions,
  hooks: CreateTorrentHooks = {},
): Promise<TorrentBuildResult> => {
  const { sourcePath, sourceKind, ...rawOptions } = options;
  const settings = normalizeTorrentOptions(rawOptions);
  const snapshot = await collectSourceFiles(
    sourcePath,
    hooks,
    sourceKind,
  );
  if (snapshot.files.length === 0) {
    throw new TorrentError('empty-source', '来源不包含任何普通文件');
  }
  const pieceLength =
    settings.pieceLength ?? suggestPieceLength(snapshot.totalSize);
  const pieceCount = countPieces(snapshot.totalSize, pieceLength);
  if (pieceCount * 20 > MAX_TORRENT_FILE_SIZE) {
    throw new TorrentError(
      'piece-table-too-large',
      '分片哈希表超出种子文件大小限制',
    );
  }
  const hasher = new PieceHasher(pieceLength, pieceCount);
  const scratch = Buffer.allocUnsafe(1024 ** 2);
  let processed = 0;
  for (const file of snapshot.files) {
    hooks.signal?.throwIfAborted();
    const currentFile = file.segments.join('/');
    hooks.onProgress?.({ processed, total: snapshot.totalSize, currentFile });
    try {
      if ((await realpath(file.absolute)) !== file.absolute) {
        throw new TorrentError('source-changed', '源文件在创建过程中发生变化');
      }
    } catch (error) {
      if (error instanceof TorrentError) {
        throw error;
      }
      throw new TorrentError('source-changed', '源文件在创建过程中发生变化');
    }
    const fd = await open(
      file.absolute,
      constants.O_RDONLY |
        (constants.O_NOFOLLOW ?? 0) |
        (constants.O_NONBLOCK ?? 0),
    ).catch(() => {
      throw new TorrentError(
        'file-read-failed',
        `无法打开源文件: ${file.absolute}`,
      );
    });
    try {
      if (!unchanged(file.stat, await fd.stat())) {
        throw new TorrentError('source-changed', '源文件在创建过程中发生变化');
      }
      let remaining = file.stat.size;
      while (remaining > 0) {
        hooks.signal?.throwIfAborted();
        const { bytesRead } = await fd.read(
          scratch,
          0,
          Math.min(scratch.length, remaining),
          null,
        );
        if (bytesRead === 0) {
          throw new TorrentError(
            'file-read-failed',
            `读取源文件失败: ${file.absolute}`,
          );
        }
        remaining -= bytesRead;
        hasher.update(scratch.subarray(0, bytesRead));
        processed += bytesRead;
        hooks.onProgress?.({
          processed,
          total: snapshot.totalSize,
          currentFile,
        });
      }
      if (!unchanged(file.stat, await fd.stat())) {
        throw new TorrentError('source-changed', '源文件在创建过程中发生变化');
      }
    } finally {
      await fd.close();
    }
  }
  await assertSnapshotStable(snapshot, hooks.signal);
  const pieces = hasher.finish();
  if (hasher.count !== pieceCount) {
    throw new TorrentError('source-changed', '分片数量与来源大小不一致');
  }
  const info: Record<string, BencodeValue> = {
    name: snapshot.name,
    'piece length': pieceLength,
    pieces,
  };
  if (snapshot.directory) {
    info.files = snapshot.files.map((file) => ({
      length: file.stat.size,
      path: file.segments,
    }));
  } else {
    info.length = snapshot.totalSize;
  }
  if (settings.private) {
    info.private = 1;
  }
  if (settings.source) {
    info.source = settings.source;
  }
  const infoHash = createHash('sha1')
    .update(encodeBencode(info))
    .digest('hex');
  const meta: Record<string, BencodeValue> = {
    info,
    'creation date': Math.floor(Date.now() / 1000),
    'created by': 'Yuna',
  };
  if (settings.trackers.length > 0) {
    meta.announce = settings.trackers[0];
    meta['announce-list'] = settings.trackers.map((tracker) => [tracker]);
  }
  if (settings.webSeeds.length > 0) {
    meta['url-list'] = settings.webSeeds;
  }
  if (settings.comment) {
    meta.comment = settings.comment;
  }
  const bytes = encodeBencode(meta);
  if (bytes.length > MAX_TORRENT_FILE_SIZE) {
    throw new TorrentError(
      'piece-table-too-large',
      '种子文件大小超出限制',
    );
  }
  hooks.onProgress?.({
    processed: snapshot.totalSize,
    total: snapshot.totalSize,
    currentFile: '',
  });
  return {
    bytes,
    infoHash,
    name: snapshot.name,
    totalSize: snapshot.totalSize,
    directory: snapshot.directory,
    fileCount: snapshot.files.length,
    pieceCount,
    pieceLength,
  };
};
