import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createAssumedCapabilities } from '../activation';
import { LegacyImportService } from '../service';
import { createMemoryLegacyImportStore } from '../store';
import type {
  LegacyImportEngine,
  LegacyImportReport,
} from '../types';
import {
  createSingleFileTorrent,
  createTestProfile,
} from './helpers/fixtures';

/** 创建测试报告 */
const createInterruptedReport = (): LegacyImportReport => ({
  runId: 'run-interrupted',
  stage: 'committing',
  processed: 0,
  total: 1,
  imported: 0,
  backupCreated: true,
  items: [
    {
      itemId: 'gid:0123456789abcdef',
      name: 'a.bin',
      saveDir: null,
      type: 'http',
      selectable: true,
      reason: 'fresh-download-required',
      outputPath: null,
      outcome: 'unprocessed',
      taskId: null,
    },
  ],
});

describe('旧版任务迁移服务', () => {
  let cleanup: () => Promise<void> = async () => undefined;

  afterEach(async () => {
    await cleanup();
  });

  it('批量导入部分失败不阻断其他条目', async () => {
    const profile = await createTestProfile();
    cleanup = profile.cleanup;
    await profile.write(
      'download.session',
      [
        'https://example.com/a.bin',
        '  gid=0123456789abcdef',
        'https://example.com/b.bin',
        '  gid=fedcba9876543210',
      ].join('\n'),
    );
    let calls = 0;
    const activated: string[] = [];
    const engine: LegacyImportEngine = {
      addHttp: async () => {
        calls += 1;
        if (calls === 2) {
          throw new Error('engine failed');
        }
        return 'a'.repeat(16);
      },
      addTorrent: async () => 'b'.repeat(16),
      activate: async (gid) => {
        activated.push(gid);
      },
    };
    const service = new LegacyImportService({
      store: createMemoryLegacyImportStore(),
      engine: () => engine,
      backupRoot: path.join(profile.root, '..', 'backups'),
      isProcessRunning: () => false,
      batchSize: 1,
    });
    const source = await service.addSource(profile.root);
    const preview = await service.scan(source.sourceHandle);
    expect(preview.items.every((item) => item.selectable)).toBe(true);
    const report = await service.commit({
      previewId: preview.previewId,
      itemIds: preview.items.map((item) => item.itemId),
    });
    await service.waitForRun(report.runId);
    const finished = service.getRun(report.runId);
    expect(finished.stage).toBe('completed');
    expect(finished.processed).toBe(2);
    expect(finished.imported).toBe(1);
    const outcomes = finished.items.map((item) => item.outcome);
    expect(outcomes).toContain('imported');
    expect(outcomes).toContain('failed');
    const imported = finished.items.find((item) => item.outcome === 'imported');
    expect(imported?.taskId).toBe('a'.repeat(16));
    const activation = await service.activate('a'.repeat(16));
    expect(activation.activation).toBe('active');
    expect(activated).toEqual(['a'.repeat(16)]);
    await service.drain();
  });

  it('取消后停止后续条目并保留已处理结果', async () => {
    const profile = await createTestProfile();
    cleanup = profile.cleanup;
    await profile.write(
      'download.session',
      [
        'https://example.com/a.bin',
        '  gid=0123456789abcdef',
        'https://example.com/b.bin',
        '  gid=fedcba9876543210',
      ].join('\n'),
    );
    const engine: LegacyImportEngine = {
      addHttp: async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
        return 'c'.repeat(16);
      },
      addTorrent: async () => 'd'.repeat(16),
      activate: async () => undefined,
    };
    const service = new LegacyImportService({
      store: createMemoryLegacyImportStore(),
      engine: () => engine,
      backupRoot: path.join(profile.root, '..', 'backups'),
      isProcessRunning: () => false,
      batchSize: 1,
    });
    const source = await service.addSource(profile.root);
    const preview = await service.scan(source.sourceHandle);
    const report = await service.commit({
      previewId: preview.previewId,
      itemIds: preview.items.map((item) => item.itemId),
    });
    service.cancel(report.runId);
    await service.waitForRun(report.runId);
    const finished = service.getRun(report.runId);
    expect(finished.stage).toBe('cancelled');
    expect(
      finished.items.some(
        (item) => item.outcome === 'failed' && item.reason === 'stopped',
      ),
    ).toBe(true);
    await service.drain();
  });

  it('恢复中断运行并标记失败', async () => {
    const store = createMemoryLegacyImportStore();
    const report = createInterruptedReport();
    store.saveRun({
      runId: report.runId,
      sourceId: 'source',
      snapshotDigest: 'digest',
      backupPath: '',
      report,
      createdAt: Date.now(),
    });
    const engine: LegacyImportEngine = {
      addHttp: async () => 'a'.repeat(16),
      addTorrent: async () => 'b'.repeat(16),
      activate: async () => undefined,
    };
    const service = new LegacyImportService({
      store,
      engine: () => engine,
      isProcessRunning: () => false,
    });
    const recovered = service.getRun(report.runId);
    expect(recovered.stage).toBe('failed');
    expect(recovered.items[0].outcome).toBe('failed');
    expect(recovered.items[0].reason).toBe('stopped');
    await service.drain();
  });

  it('HTTP 检查点存在时使用继续下载', async () => {
    const profile = await createTestProfile();
    cleanup = profile.cleanup;
    await writeFile(path.join(profile.downloadDir, 'a.bin'), 'payload');
    await writeFile(path.join(profile.downloadDir, 'a.bin.aria2'), 'control');
    await profile.write(
      'download.session',
      ['https://example.com/a.bin', '  gid=0123456789abcdef'].join('\n'),
    );
    const options: Array<Record<string, string>> = [];
    const engine: LegacyImportEngine = {
      capabilities: async () => createAssumedCapabilities(),
      addHttp: async (input) => {
        options.push(input.options);
        return 'a'.repeat(16);
      },
      addTorrent: async () => 'b'.repeat(16),
      activate: async () => undefined,
    };
    const service = new LegacyImportService({
      store: createMemoryLegacyImportStore(),
      engine: () => engine,
      backupRoot: path.join(profile.root, '..', 'backups'),
      isProcessRunning: () => false,
    });
    const source = await service.addSource(profile.root);
    const preview = await service.scan(source.sourceHandle);
    expect(preview.checkpointImportAvailable).toBe(true);
    const report = await service.commit({
      previewId: preview.previewId,
      itemIds: preview.items.map((item) => item.itemId),
    });
    await service.waitForRun(report.runId);
    const finished = service.getRun(report.runId);
    expect(finished.items[0].reason).toBe('progress-retained');
    expect(options[0].continue).toBe('true');
    await service.drain();
  });

  it('HTTP 控制文件过期时回退重新下载', async () => {
    const profile = await createTestProfile();
    cleanup = profile.cleanup;
    await writeFile(path.join(profile.downloadDir, 'a.bin.aria2'), 'control');
    await profile.write(
      'download.session',
      ['https://example.com/a.bin', '  gid=0123456789abcdef'].join('\n'),
    );
    const options: Array<Record<string, string>> = [];
    const engine: LegacyImportEngine = {
      capabilities: async () => createAssumedCapabilities(),
      addHttp: async (input) => {
        options.push(input.options);
        return 'a'.repeat(16);
      },
      addTorrent: async () => 'b'.repeat(16),
      activate: async () => undefined,
    };
    const service = new LegacyImportService({
      store: createMemoryLegacyImportStore(),
      engine: () => engine,
      backupRoot: path.join(profile.root, '..', 'backups'),
      isProcessRunning: () => false,
    });
    const source = await service.addSource(profile.root);
    const preview = await service.scan(source.sourceHandle);
    const report = await service.commit({
      previewId: preview.previewId,
      itemIds: preview.items.map((item) => item.itemId),
    });
    await service.waitForRun(report.runId);
    const finished = service.getRun(report.runId);
    expect(finished.items[0].reason).toBe('fresh-download-required');
    expect(options[0].continue).toBe('false');
    expect(options[0]['remove-control-file']).toBe('true');
    await service.drain();
  });

  it('HTTP 恢复失败时回退重新下载', async () => {
    const profile = await createTestProfile();
    cleanup = profile.cleanup;
    await writeFile(path.join(profile.downloadDir, 'a.bin'), 'payload');
    await writeFile(path.join(profile.downloadDir, 'a.bin.aria2'), 'control');
    await profile.write(
      'download.session',
      ['https://example.com/a.bin', '  gid=0123456789abcdef'].join('\n'),
    );
    const options: Array<Record<string, string>> = [];
    let calls = 0;
    const engine: LegacyImportEngine = {
      capabilities: async () => createAssumedCapabilities(),
      addHttp: async (input) => {
        calls += 1;
        if (calls === 1) {
          throw new Error('resume failed');
        }
        options.push(input.options);
        return 'a'.repeat(16);
      },
      addTorrent: async () => 'b'.repeat(16),
      activate: async () => undefined,
    };
    const service = new LegacyImportService({
      store: createMemoryLegacyImportStore(),
      engine: () => engine,
      backupRoot: path.join(profile.root, '..', 'backups'),
      isProcessRunning: () => false,
    });
    const source = await service.addSource(profile.root);
    const preview = await service.scan(source.sourceHandle);
    const report = await service.commit({
      previewId: preview.previewId,
      itemIds: preview.items.map((item) => item.itemId),
    });
    await service.waitForRun(report.runId);
    const finished = service.getRun(report.runId);
    expect(finished.items[0].outcome).toBe('imported');
    expect(finished.items[0].reason).toBe('fresh-download-required');
    expect(options[0].continue).toBe('false');
    expect(options[0]['remove-control-file']).toBe('true');
    await service.drain();
  });

  it('BT 检查点存在时校验并恢复', async () => {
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
    const options: Array<Record<string, string>> = [];
    const engine: LegacyImportEngine = {
      capabilities: async () => createAssumedCapabilities(),
      addHttp: async () => 'a'.repeat(16),
      addTorrent: async (input) => {
        options.push(input.options);
        return 'b'.repeat(16);
      },
      activate: async () => undefined,
    };
    const service = new LegacyImportService({
      store: createMemoryLegacyImportStore(),
      engine: () => engine,
      backupRoot: path.join(profile.root, '..', 'backups'),
      isProcessRunning: () => false,
    });
    const source = await service.addSource(profile.root);
    const preview = await service.scan(source.sourceHandle);
    const report = await service.commit({
      previewId: preview.previewId,
      itemIds: preview.items.map((item) => item.itemId),
    });
    await service.waitForRun(report.runId);
    const finished = service.getRun(report.runId);
    expect(finished.items[0].reason).toBe('verification-required');
    expect(options[0]['check-integrity']).toBe('true');
    expect(options[0]['bt-seed-unverified']).toBe('false');
    await service.drain();
  });

  it('BT 恢复失败时回退重新下载', async () => {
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
    const options: Array<Record<string, string>> = [];
    let calls = 0;
    const engine: LegacyImportEngine = {
      capabilities: async () => createAssumedCapabilities(),
      addHttp: async () => 'a'.repeat(16),
      addTorrent: async (input) => {
        calls += 1;
        if (calls === 1) {
          throw new Error('resume failed');
        }
        options.push(input.options);
        return 'b'.repeat(16);
      },
      activate: async () => undefined,
    };
    const service = new LegacyImportService({
      store: createMemoryLegacyImportStore(),
      engine: () => engine,
      backupRoot: path.join(profile.root, '..', 'backups'),
      isProcessRunning: () => false,
    });
    const source = await service.addSource(profile.root);
    const preview = await service.scan(source.sourceHandle);
    const report = await service.commit({
      previewId: preview.previewId,
      itemIds: preview.items.map((item) => item.itemId),
    });
    await service.waitForRun(report.runId);
    const finished = service.getRun(report.runId);
    expect(finished.items[0].outcome).toBe('imported');
    expect(finished.items[0].reason).toBe('fresh-download-required');
    expect(options[0]['check-integrity']).toBe('false');
    expect(options[0]['remove-control-file']).toBe('true');
    await service.drain();
  });
});
