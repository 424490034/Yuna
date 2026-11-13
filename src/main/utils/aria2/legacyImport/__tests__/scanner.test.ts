import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  createAssumedCapabilities,
  createUnavailableCapabilities,
} from '../activation';
import { authorizeLegacySource } from '../profile';
import { scanLegacySource } from '../scanner';
import type { LegacyLedgerRecord } from '../types';
import {
  createMultiFileTorrent,
  createSingleFileTorrent,
  createTestProfile,
} from './helpers/fixtures';

/** 扫描依赖 */
const scanDeps = {
  isProcessRunning: () => false,
};

describe('旧版来源扫描与预检原因', () => {
  let cleanup: () => Promise<void> = async () => undefined;

  afterEach(async () => {
    await cleanup();
  });

  it('HTTP 无历史文件时需重新下载', async () => {
    const profile = await createTestProfile();
    cleanup = profile.cleanup;
    await profile.write(
      'download.session',
      [
        'https://example.com/a.bin',
        '  gid=0123456789abcdef',
        `  dir=${profile.downloadDir}`,
      ].join('\n'),
    );
    const source = await authorizeLegacySource(profile.root);
    const snapshot = await scanLegacySource(source, scanDeps);
    expect(snapshot.candidates[0].item.reason).toBe(
      'fresh-download-required',
    );
    expect(snapshot.candidates[0].item.selectable).toBe(true);
    expect(snapshot.candidates[0].outputPath).toBe(
      path.join(profile.downloadDir, 'a.bin'),
    );
  });

  it('HTTP 目标已存在且无控制文件时判定路径冲突', async () => {
    const profile = await createTestProfile();
    cleanup = profile.cleanup;
    await writeFile(path.join(profile.downloadDir, 'a.bin'), 'x');
    await profile.write(
      'download.session',
      ['https://example.com/a.bin', '  gid=0123456789abcdef'].join('\n'),
    );
    const source = await authorizeLegacySource(profile.root);
    const snapshot = await scanLegacySource(source, scanDeps);
    expect(snapshot.candidates[0].item.reason).toBe('path-conflict');
    expect(snapshot.candidates[0].item.selectable).toBe(false);
  });

  it('不安全输出路径拒绝选择', async () => {
    const profile = await createTestProfile();
    cleanup = profile.cleanup;
    await profile.write(
      'download.session',
      [
        'https://example.com/a.bin',
        '  gid=0123456789abcdef',
        '  out=../evil',
      ].join('\n'),
    );
    const source = await authorizeLegacySource(profile.root);
    const snapshot = await scanLegacySource(source, scanDeps);
    expect(snapshot.candidates[0].item.reason).toBe('unsafe-path');
    expect(snapshot.candidates[0].item.selectable).toBe(false);
  });

  it('磁力链接需要元数据', async () => {
    const profile = await createTestProfile();
    cleanup = profile.cleanup;
    await profile.write(
      'download.session',
      [
        'magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&dn=test',
        '  gid=0123456789abcdef',
      ].join('\n'),
    );
    const source = await authorizeLegacySource(profile.root);
    const snapshot = await scanLegacySource(source, scanDeps);
    expect(snapshot.candidates[0].item.reason).toBe('metadata-required');
  });

  it('BT 元数据可用时进入校验并保留 Tracker 与已选文件', async () => {
    const profile = await createTestProfile();
    cleanup = profile.cleanup;
    await profile.write('meta.torrent', createSingleFileTorrent());
    await profile.write(
      'download.session',
      [
        'meta.torrent',
        '  gid=0123456789abcdef',
        '  select-file=1',
      ].join('\n'),
    );
    const source = await authorizeLegacySource(profile.root);
    const snapshot = await scanLegacySource(source, scanDeps);
    const candidate = snapshot.candidates[0];
    expect(candidate.item.type).toBe('bt');
    expect(candidate.item.reason).toBe('verification-required');
    expect(candidate.item.selectedFiles).toEqual([1]);
    expect(candidate.item.trackers).toContain(
      'http://tracker.example/announce',
    );
    expect(candidate.torrent?.infoHash).toHaveLength(40);
  });

  it('BT 外部元数据引用需要用户提供元数据', async () => {
    const profile = await createTestProfile();
    cleanup = profile.cleanup;
    await profile.write(
      'download.session',
      [
        'D:\\other\\meta.torrent',
        '  gid=0123456789abcdef',
      ].join('\n'),
    );
    const source = await authorizeLegacySource(profile.root);
    const snapshot = await scanLegacySource(source, scanDeps);
    expect(snapshot.candidates[0].item.reason).toBe('metadata-required');
    expect(snapshot.candidates[0].item.selectable).toBe(false);
  });

  it('多文件 BT 未指定文件选择时需选择', async () => {
    const profile = await createTestProfile();
    cleanup = profile.cleanup;
    await profile.write('meta.torrent', createMultiFileTorrent());
    await profile.write(
      'download.session',
      ['meta.torrent', '  gid=0123456789abcdef'].join('\n'),
    );
    const source = await authorizeLegacySource(profile.root);
    const snapshot = await scanLegacySource(source, scanDeps);
    expect(snapshot.candidates[0].item.reason).toBe('selection-required');
    expect(snapshot.candidates[0].item.selectable).toBe(true);
  });

  it('账本命中时标记已导入', async () => {
    const profile = await createTestProfile();
    cleanup = profile.cleanup;
    await profile.write(
      'download.session',
      ['https://example.com/a.bin', '  gid=0123456789abcdef'].join('\n'),
    );
    const source = await authorizeLegacySource(profile.root);
    const base = await scanLegacySource(source, scanDeps);
    const entryDigest = base.candidates[0].entry.digest;
    const ledger = new Map<string, LegacyLedgerRecord>([
      [
        'gid:0123456789abcdef',
        {
          sourceId: base.sourceId,
          itemKey: 'gid:0123456789abcdef',
          entryDigest,
          taskId: 'a'.repeat(16),
          activation: 'inactive',
          state: 'imported',
        },
      ],
    ]);
    const snapshot = await scanLegacySource(source, {
      ...scanDeps,
      ledger,
    });
    expect(snapshot.candidates[0].item.reason).toBe('already-imported');
    expect(snapshot.candidates[0].item.selectable).toBe(false);
  });

  it('HTTP 目标与控制文件存在时保留进度', async () => {
    const profile = await createTestProfile();
    cleanup = profile.cleanup;
    await writeFile(path.join(profile.downloadDir, 'a.bin'), 'payload');
    await writeFile(path.join(profile.downloadDir, 'a.bin.aria2'), 'control');
    await profile.write(
      'download.session',
      ['https://example.com/a.bin', '  gid=0123456789abcdef'].join('\n'),
    );
    const source = await authorizeLegacySource(profile.root);
    const snapshot = await scanLegacySource(source, {
      ...scanDeps,
      capabilities: createAssumedCapabilities(),
    });
    expect(snapshot.candidates[0].item.reason).toBe('progress-retained');
    expect(snapshot.candidates[0].item.selectable).toBe(true);
  });

  it('HTTP 控制文件为空时需校验', async () => {
    const profile = await createTestProfile();
    cleanup = profile.cleanup;
    await writeFile(path.join(profile.downloadDir, 'a.bin'), 'payload');
    await writeFile(path.join(profile.downloadDir, 'a.bin.aria2'), '');
    await profile.write(
      'download.session',
      ['https://example.com/a.bin', '  gid=0123456789abcdef'].join('\n'),
    );
    const source = await authorizeLegacySource(profile.root);
    const snapshot = await scanLegacySource(source, {
      ...scanDeps,
      capabilities: createAssumedCapabilities(),
    });
    expect(snapshot.candidates[0].item.reason).toBe('verification-required');
    expect(snapshot.candidates[0].item.selectable).toBe(true);
  });

  it('引擎不可用时检查点条目不可激活', async () => {
    const profile = await createTestProfile();
    cleanup = profile.cleanup;
    await writeFile(path.join(profile.downloadDir, 'a.bin'), 'payload');
    await writeFile(path.join(profile.downloadDir, 'a.bin.aria2'), 'control');
    await profile.write(
      'download.session',
      ['https://example.com/a.bin', '  gid=0123456789abcdef'].join('\n'),
    );
    const source = await authorizeLegacySource(profile.root);
    const snapshot = await scanLegacySource(source, {
      ...scanDeps,
      capabilities: createUnavailableCapabilities(),
    });
    expect(snapshot.candidates[0].item.reason).toBe('activation-unavailable');
    expect(snapshot.candidates[0].item.selectable).toBe(false);
  });

  it('BT 控制文件存在时进入校验', async () => {
    const profile = await createTestProfile();
    cleanup = profile.cleanup;
    await profile.write('meta.torrent', createSingleFileTorrent());
    await writeFile(path.join(profile.downloadDir, 'movie.bin'), 'payload');
    await writeFile(
      path.join(profile.downloadDir, 'movie.bin.aria2'),
      'control',
    );
    await profile.write(
      'download.session',
      ['meta.torrent', '  gid=0123456789abcdef', '  select-file=1'].join('\n'),
    );
    const source = await authorizeLegacySource(profile.root);
    const snapshot = await scanLegacySource(source, {
      ...scanDeps,
      capabilities: createAssumedCapabilities(),
    });
    expect(snapshot.candidates[0].item.reason).toBe('verification-required');
    expect(snapshot.candidates[0].item.selectable).toBe(true);
  });

  it('同批次输出路径重复时后者路径冲突', async () => {
    const profile = await createTestProfile();
    cleanup = profile.cleanup;
    await profile.write(
      'download.session',
      [
        'https://example.com/a.bin',
        '  gid=0123456789abcdef',
        '  out=same.bin',
        'https://example.com/b.bin',
        '  gid=fedcba9876543210',
        '  out=same.bin',
      ].join('\n'),
    );
    const source = await authorizeLegacySource(profile.root);
    const snapshot = await scanLegacySource(source, scanDeps);
    const reasons = snapshot.candidates.map((candidate) => candidate.item.reason);
    expect(reasons).toContain('path-conflict');
  });
});
