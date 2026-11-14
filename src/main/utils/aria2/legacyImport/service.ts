import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { mkdir, open } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { aria2Logger } from '../../logger';
import { getUserDataPath } from '../utils';
import { buildRequestOptions } from './sessionParser';
import {
  authorizeLegacySource,
  digestBytes,
  probeLegacySource,
} from './profile';
import {
  createAssumedCapabilities,
  createUnavailableCapabilities,
  decideBtActivation,
  decideHttpActivation,
} from './activation';
import type { LegacyActivationDecision } from './activation';
import { authorizeLegacyPath } from './authorization';
import { scanLegacySource } from './scanner';
import { LegacyImportStore } from './store';
import type { LegacyImportStoreLike } from './store';
import type {
  LegacyCandidate,
  LegacyDetectResult,
  LegacyEngineCapabilities,
  LegacyImportEngineProvider,
  LegacyImportPreview,
  LegacyImportReport,
  LegacyImportReportItem,
  LegacyImportSource,
  LegacySnapshot,
  LegacySource,
} from './types';

/** 预览有效期（15 分钟） */
const PREVIEW_TTL = 15 * 60 * 1000;

/** 最大来源数 */
const MAX_SOURCES = 16;

/** 最大预览数 */
const MAX_PREVIEWS = 4;

/** 默认批大小 */
const DEFAULT_BATCH_SIZE = 25;

/** 服务依赖 */
export interface LegacyImportServiceDeps {
  /** 存储实例 */
  store?: LegacyImportStoreLike;
  /** 引擎提供者 */
  engine?: LegacyImportEngineProvider;
  /** 备份根目录 */
  backupRoot?: string;
  /** 进程存活判断 */
  isProcessRunning?: (pid: number) => boolean;
  /** 当前时间 */
  now?: () => number;
  /** 批大小 */
  batchSize?: number;
}

/** 预览状态 */
interface PreviewState {
  /** 预览数据 */
  dto: LegacyImportPreview;
  /** 扫描快照 */
  snapshot: LegacySnapshot;
  /** 已提交运行标识 */
  committedRunId?: string;
}

/** 默认进程存活判断 */
const defaultIsProcessRunning = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/**
 * 计算默认旧版 profile 候选路径
 * @returns 候选路径列表
 */
export const defaultLegacyProfileRoots = (): string[] => {
  const home = os.homedir();
  const appData = process.env.APPDATA ?? '';
  const candidates = [
    appData ? path.join(appData, 'Motrix') : '',
    path.join(home, 'Library', 'Application Support', 'Motrix'),
    path.join(home, '.config', 'Motrix'),
  ];
  return [...new Set(candidates.filter(Boolean))];
};

/**
 * 将文件序号压缩为 aria2 范围表达
 * @param files 文件序号（1 起）
 * @returns select-file 值
 */
const toSelectFileValue = (files: number[]): string => {
  const sorted = [...new Set(files)].sort((left, right) => left - right);
  const ranges: string[] = [];
  let start = 0;
  let end = 0;
  for (const file of sorted) {
    if (!start) {
      start = file;
      end = file;
      continue;
    }
    if (file === end + 1) {
      end = file;
      continue;
    }
    ranges.push(start === end ? String(start) : `${start}-${end}`);
    start = file;
    end = file;
  }
  if (start) {
    ranges.push(start === end ? String(start) : `${start}-${end}`);
  }
  return ranges.join(',');
};

/**
 * 旧版任务迁移服务
 * 负责来源识别、扫描预览、批量导入、报告、取消与激活
 */
export class LegacyImportService {
  /** 存储 */
  private readonly store: LegacyImportStoreLike;

  /** 引擎提供者 */
  private readonly engine: LegacyImportEngineProvider;

  /** 备份根目录 */
  private readonly backupRoot: string;

  /** 进程存活判断 */
  private readonly isProcessRunning: (pid: number) => boolean;

  /** 当前时间 */
  private readonly now: () => number;

  /** 批大小 */
  private readonly batchSize: number;

  /** 已授权来源 */
  private readonly sources = new Map<string, LegacySource>();

  /** 预览缓存 */
  private readonly previews = new Map<string, PreviewState>();

  /** 已请求取消的运行 */
  private readonly cancelled = new Set<string>();

  /** 运行中的任务 */
  private readonly runningJobs = new Map<string, Promise<void>>();

  /** 当前活跃运行 */
  private activeRun: string | null = null;

  /** 当前扫描任务 */
  private scanWork: Promise<LegacyImportPreview> | null = null;

  constructor(deps: LegacyImportServiceDeps = {}) {
    this.store = deps.store ?? new LegacyImportStore();
    this.engine = deps.engine ?? (() => null);
    this.backupRoot =
      deps.backupRoot ??
      path.resolve(getUserDataPath(), './aria2/legacy-import-backups');
    this.isProcessRunning = deps.isProcessRunning ?? defaultIsProcessRunning;
    this.now = deps.now ?? Date.now;
    this.batchSize = deps.batchSize ?? DEFAULT_BATCH_SIZE;
    this.store.markInterruptedRuns();
  }

  /**
   * 探测当前引擎能力
   * @returns 引擎能力
   */
  private async probeCapabilities(): Promise<LegacyEngineCapabilities> {
    const engine = this.engine();
    if (!engine) {
      return createUnavailableCapabilities();
    }
    if (!engine.capabilities) {
      return createAssumedCapabilities();
    }
    try {
      return await engine.capabilities();
    } catch {
      return createUnavailableCapabilities();
    }
  }

  /**
   * 识别候选路径
   * @param paths 候选路径
   * @returns 识别结果
   */
  async detect(paths?: string[]): Promise<LegacyDetectResult> {
    const explicit = Boolean(paths && paths.length);
    const candidates =
      explicit && paths ? paths : defaultLegacyProfileRoots();
    const sources: LegacyImportSource[] = [];
    const rejected: Array<{ dataPath: string; errorCode: string }> = [];
    for (const candidate of candidates) {
      try {
        const source = await this.addSource(candidate);
        if (!sources.some((item) => item.sourceHandle === source.sourceHandle)) {
          sources.push(source);
        }
      } catch (error) {
        if (explicit) {
          rejected.push({
            dataPath: candidate,
            errorCode:
              error instanceof Error
                ? error.message
                : 'legacyImport.errors.failed',
          });
        }
      }
    }
    return { sources, rejected };
  }

  /**
   * 添加来源
   * @param root 来源目录
   * @returns 来源信息
   */
  async addSource(root: string): Promise<LegacyImportSource> {
    const source = await authorizeLegacySource(root);
    await probeLegacySource(source);
    for (const [handle, existing] of this.sources) {
      if (
        existing.root === source.root &&
        existing.identity === source.identity
      ) {
        return {
          sourceHandle: handle,
          name: path.basename(source.root),
          dataPath: source.root,
        };
      }
    }
    if (this.sources.size >= MAX_SOURCES) {
      throw new Error('legacyImport.errors.tooManySources');
    }
    const sourceHandle = randomUUID();
    this.sources.set(sourceHandle, source);
    return {
      sourceHandle,
      name: path.basename(source.root),
      dataPath: source.root,
    };
  }

  /**
   * 扫描来源生成预览
   * @param sourceHandle 来源句柄
   * @returns 迁移预览
   */
  scan(sourceHandle: string): Promise<LegacyImportPreview> {
    if (this.scanWork || this.activeRun) {
      return Promise.reject(new Error('legacyImport.errors.busy'));
    }
    const work = this.scanPreview(sourceHandle).finally(() => {
      if (this.scanWork === work) {
        this.scanWork = null;
      }
    });
    this.scanWork = work;
    return work;
  }

  /**
   * 执行扫描并构建预览
   * @param sourceHandle 来源句柄
   * @returns 迁移预览
   */
  private async scanPreview(
    sourceHandle: string,
  ): Promise<LegacyImportPreview> {
    const source = this.sources.get(sourceHandle);
    if (!source) {
      throw new Error('legacyImport.errors.sourceNotAuthorized');
    }
    const capabilities = await this.probeCapabilities();
    const snapshot = await scanLegacySource(source, {
      isProcessRunning: this.isProcessRunning,
      capabilities,
      ledger: this.store.getLedgerMap(createSourceId(source)),
    });
    this.expirePreviews();
    while (this.previews.size >= MAX_PREVIEWS) {
      const oldest = this.previews.keys().next().value;
      if (!oldest) {
        break;
      }
      this.previews.delete(oldest);
    }
    const dto: LegacyImportPreview = {
      previewId: randomUUID(),
      sourceHandle,
      sourceName: path.basename(source.root),
      items: snapshot.candidates.map((candidate) => candidate.item),
      running: snapshot.running,
      checkpointImportAvailable:
        capabilities.available && capabilities.supportsCheckpoint,
      expiresAt: this.now() + PREVIEW_TTL,
    };
    this.previews.set(dto.previewId, { dto, snapshot });
    return dto;
  }

  /**
   * 提交迁移
   * @param input 提交参数
   * @returns 初始报告
   */
  async commit(input: {
    previewId: string;
    itemIds: string[];
  }): Promise<LegacyImportReport> {
    this.expirePreviews();
    const preview = this.previews.get(input.previewId);
    if (!preview || preview.dto.expiresAt < this.now()) {
      throw new Error('legacyImport.errors.expiredPreview');
    }
    if (preview.committedRunId) {
      return this.getRun(preview.committedRunId);
    }
    if (this.activeRun || this.scanWork) {
      throw new Error('legacyImport.errors.busy');
    }
    const ids = new Set(input.itemIds);
    if (
      ids.size !== input.itemIds.length ||
      input.itemIds.length === 0 ||
      input.itemIds.some(
        (id) =>
          !preview.dto.items.some(
            (item) => item.itemId === id && item.selectable,
          ),
      )
    ) {
      throw new Error('legacyImport.errors.invalidSelection');
    }
    if (preview.snapshot.running) {
      throw new Error('legacyImport.errors.running');
    }
    const selected = preview.snapshot.candidates.filter((candidate) =>
      ids.has(candidate.item.itemId),
    );
    const runId = randomUUID();
    this.activeRun = runId;
    let report: LegacyImportReport;
    try {
      this.assertNoOverlaps(selected);
      await this.assertSnapshotCurrent(preview.snapshot);
      report = this.buildInitialReport(preview, ids, runId);
      this.store.saveRun({
        runId,
        sourceId: preview.snapshot.sourceId,
        snapshotDigest: preview.snapshot.digest,
        backupPath: '',
        report,
        createdAt: this.now(),
      });
    } catch (error) {
      this.activeRun = null;
      throw error;
    }
    preview.committedRunId = runId;
    const job = this.runJob(runId, preview, selected, report).finally(() => {
      this.activeRun = null;
      this.runningJobs.delete(runId);
      this.cancelled.delete(runId);
    });
    this.runningJobs.set(runId, job);
    void job.catch(() => undefined);
    return this.getRun(runId);
  }

  /**
   * 构建初始报告
   * @param preview 预览
   * @param ids 选中条目
   * @param runId 运行标识
   * @returns 报告
   */
  private buildInitialReport(
    preview: PreviewState,
    ids: Set<string>,
    runId: string,
  ): LegacyImportReport {
    const items: LegacyImportReportItem[] = preview.dto.items.map((item) => {
      const selected = ids.has(item.itemId);
      return {
        ...item,
        outcome: selected ? 'unprocessed' : 'skipped',
        taskId: null,
        activation: selected ? 'inactive' : undefined,
        reason:
          item.selectable && !selected ? 'not-selected' : item.reason,
      };
    });
    return {
      runId,
      stage: 'backing-up',
      processed: 0,
      total: ids.size,
      imported: 0,
      backupCreated: false,
      items,
    };
  }

  /**
   * 执行备份与批量导入
   * @param runId 运行标识
   * @param preview 预览
   * @param selected 选中候选
   * @param report 报告
   */
  private async runJob(
    runId: string,
    preview: PreviewState,
    selected: LegacyCandidate[],
    report: LegacyImportReport,
  ): Promise<void> {
    try {
      const backupPath = await this.backup(preview.snapshot, runId);
      report.backupCreated = true;
      report.backupPath = backupPath;
      report.stage = 'committing';
      this.store.updateReport(runId, report, backupPath);
      const capabilities = await this.probeCapabilities();
      for (
        let offset = 0;
        offset < selected.length;
        offset += this.batchSize
      ) {
        await new Promise<void>((resolve) => setImmediate(resolve));
        if (this.cancelled.has(runId)) {
          break;
        }
        await this.assertSnapshotCurrent(preview.snapshot);
        const batch = selected.slice(offset, offset + this.batchSize);
        for (const candidate of batch) {
          if (this.cancelled.has(runId)) {
            break;
          }
          await this.importCandidate(
            runId,
            preview.snapshot.sourceId,
            candidate,
            report,
            capabilities,
          );
        }
        this.store.updateReport(runId, report);
      }
      const stopped = this.cancelled.has(runId);
      for (const item of report.items) {
        if (stopped && item.outcome === 'unprocessed') {
          item.outcome = 'failed';
          item.reason = 'stopped';
        }
      }
      report.stage = stopped ? 'cancelled' : 'completed';
      this.store.updateReport(runId, report);
    } catch (error) {
      const changed =
        error instanceof Error && /changedSource|errors\.running/.test(error.message);
      report.stage = 'failed';
      for (const item of report.items) {
        if (item.outcome !== 'unprocessed') {
          continue;
        }
        item.outcome = 'failed';
        item.reason = changed ? 'changed-source' : 'commit-failed';
        report.processed += 1;
      }
      this.store.updateReport(runId, report);
    }
  }

  /**
   * 导入单个候选，失败不阻断其他条目
   * @param runId 运行标识
   * @param sourceId 来源标识
   * @param candidate 候选
   * @param report 报告
   * @param capabilities 引擎能力
   */
  private async importCandidate(
    runId: string,
    sourceId: string,
    candidate: LegacyCandidate,
    report: LegacyImportReport,
    capabilities: LegacyEngineCapabilities,
  ): Promise<void> {
    const item = report.items.find(
      (entry) => entry.itemId === candidate.item.itemId,
    );
    if (!item || !candidate.outputPath) {
      return;
    }
    const outputPath = candidate.outputPath;
    let decision: LegacyActivationDecision;
    try {
      const saveDir = path.dirname(outputPath);
      await authorizeLegacyPath({
        candidate: outputPath,
        roots: [saveDir],
        allowMissing: true,
      });
      await authorizeLegacyPath({
        candidate: `${outputPath}.aria2`,
        roots: [saveDir],
        allowMissing: true,
      });
      if (candidate.torrent?.multiFile) {
        for (const file of candidate.torrent.files) {
          await authorizeLegacyPath({
            candidate: path.join(outputPath, file.path),
            roots: [saveDir],
            allowMissing: true,
          });
        }
      }
      decision =
        candidate.item.type === 'http'
          ? await decideHttpActivation({
              outputPath,
              capabilities,
            })
          : await decideBtActivation({
              outputPath,
              multiFile: candidate.torrent?.multiFile ?? false,
              capabilities,
            });
    } catch {
      item.outcome = 'failed';
      item.reason = 'unsafe-path';
      item.taskId = null;
      report.processed += 1;
      this.store.updateReport(runId, report);
      return;
    }
    item.reason = decision.reason;
    if (decision.outcome === 'unavailable') {
      item.outcome = 'failed';
      item.taskId = null;
      report.processed += 1;
      this.store.updateReport(runId, report);
      return;
    }
    try {
      const engine = this.engine();
      if (!engine) {
        throw new Error('legacyImport.errors.engineUnavailable');
      }
      const buildOptions = (resuming: boolean): Record<string, string> => {
        if (candidate.item.type === 'http') {
          const options: Record<string, string> = {
            dir: path.dirname(outputPath),
            out: path.basename(outputPath),
            pause: 'true',
            continue: resuming ? 'true' : 'false',
            'allow-overwrite': 'false',
            'auto-file-renaming': 'false',
            'check-integrity': 'false',
            ...buildRequestOptions(candidate.entry, 'http'),
          };
          if (!resuming && decision.controlPresent) {
            options['remove-control-file'] = 'true';
          }
          return options;
        }
        const options: Record<string, string> = {
          dir: path.dirname(outputPath),
          pause: 'true',
          'bt-save-metadata': 'false',
          'seed-time': '0',
          'bt-seed-unverified': resuming ? 'false' : 'true',
          'check-integrity': resuming ? 'true' : 'false',
          'allow-overwrite': 'false',
          'auto-file-renaming': 'false',
        };
        if (!resuming && decision.controlPresent) {
          options['remove-control-file'] = 'true';
        }
        if (candidate.selectionKnown && candidate.selectedFiles.length) {
          options['select-file'] = toSelectFileValue(candidate.selectedFiles);
        }
        if (candidate.trackers.length) {
          options['bt-tracker'] = candidate.trackers.join(',');
        }
        return options;
      };
      const addTask = async (resuming: boolean): Promise<string> => {
        if (candidate.item.type === 'http') {
          return engine.addHttp({
            uris: candidate.entry.uris,
            options: buildOptions(resuming),
          });
        }
        if (!candidate.torrentBytes) {
          throw new Error('legacyImport.errors.metadataMissing');
        }
        return engine.addTorrent({
          torrentBase64: candidate.torrentBytes.toString('base64'),
          options: buildOptions(resuming),
        });
      };
      const resuming = decision.outcome === 'resume';
      let taskId: string;
      try {
        taskId = await addTask(resuming);
      } catch (error) {
        if (!resuming) {
          throw error;
        }
        taskId = await addTask(false);
        item.reason = 'fresh-download-required';
      }
      item.outcome = 'imported';
      item.taskId = taskId;
      item.activation = 'inactive';
      report.imported += 1;
      report.processed += 1;
      try {
        this.store.upsertLedger({
          sourceId,
          itemKey: candidate.entry.itemKey,
          entryDigest: candidate.entry.digest,
          taskId,
          activation: 'inactive',
          state: 'imported',
        });
      } catch (ledgerError) {
        aria2Logger.warn(
          '[LegacyImport] 写入导入账本失败:',
          ledgerError instanceof Error
            ? ledgerError.message
            : String(ledgerError),
        );
      }
    } catch {
      item.outcome = 'failed';
      item.reason = 'commit-failed';
      item.taskId = null;
      report.processed += 1;
    }
    this.store.updateReport(runId, report);
  }

  /**
   * 校验快照仍然有效
   * @param snapshot 快照
   */
  private async assertSnapshotCurrent(snapshot: LegacySnapshot): Promise<void> {
    const capabilities = await this.probeCapabilities();
    const current = await scanLegacySource(snapshot.source, {
      isProcessRunning: this.isProcessRunning,
      capabilities,
      ledger: this.store.getLedgerMap(snapshot.sourceId),
    });
    if (current.digest !== snapshot.digest) {
      throw new Error('legacyImport.errors.changedSource');
    }
    if (current.running) {
      throw new Error('legacyImport.errors.running');
    }
  }

  /**
   * 校验选中条目输出路径不重叠
   * @param selected 选中候选
   */
  private assertNoOverlaps(selected: LegacyCandidate[]): void {
    const seen: string[] = [];
    for (const candidate of selected) {
      if (!candidate.outputPath) {
        throw new Error('legacyImport.errors.unsafePath');
      }
      const identity = candidate.outputPath.toLowerCase();
      if (
        seen.some(
          (other) =>
            identity === other ||
            identity.startsWith(`${other}${path.sep}`) ||
            other.startsWith(`${identity}${path.sep}`),
        )
      ) {
        throw new Error('legacyImport.errors.pathConflict');
      }
      seen.push(identity);
    }
  }

  /**
   * 备份来源文件
   * @param snapshot 快照
   * @param runId 运行标识
   * @returns 备份目录
   */
  private async backup(
    snapshot: LegacySnapshot,
    runId: string,
  ): Promise<string> {
    await mkdir(this.backupRoot, { recursive: true, mode: 0o700 });
    const target = path.join(this.backupRoot, runId);
    await mkdir(target, { recursive: true, mode: 0o700 });
    const written = new Set<string>();
    for (const file of snapshot.files) {
      if (written.has(file.relativePath)) {
        continue;
      }
      written.add(file.relativePath);
      const parts = file.relativePath.split(/[\\/]/);
      if (parts.some((part) => !part || part === '.' || part === '..')) {
        throw new Error('legacyImport.errors.unsafeBackup');
      }
      const filename = path.join(target, ...parts);
      await mkdir(path.dirname(filename), { recursive: true, mode: 0o700 });
      if (!filename.startsWith(`${target}${path.sep}`)) {
        throw new Error('legacyImport.errors.unsafeBackup');
      }
      const handle = await open(
        filename,
        constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL,
        0o600,
      );
      try {
        await handle.writeFile(file.bytes);
        await handle.sync();
      } finally {
        await handle.close();
      }
    }
    const manifest = Buffer.from(
      JSON.stringify({
        version: 1,
        sourceId: snapshot.sourceId,
        snapshotDigest: snapshot.digest,
        files: snapshot.files.map(({ relativePath, digest }) => ({
          relativePath,
          digest,
        })),
      }),
    );
    const handle = await open(
      path.join(target, 'manifest.json'),
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL,
      0o600,
    );
    try {
      await handle.writeFile(manifest);
      await handle.sync();
    } finally {
      await handle.close();
    }
    return target;
  }

  /**
   * 读取运行报告
   * @param runId 运行标识
   * @returns 报告
   */
  getRun(runId: string): LegacyImportReport {
    const report = this.store.getRun(runId);
    if (!report) {
      throw new Error('legacyImport.errors.unknownRun');
    }
    return report;
  }

  /**
   * 请求取消运行
   * @param runId 运行标识
   * @returns 报告
   */
  cancel(runId: string): LegacyImportReport {
    const report = this.getRun(runId);
    if (this.activeRun === runId) {
      this.cancelled.add(runId);
    }
    return report;
  }

  /**
   * 激活已导入任务
   * @param taskId 任务 GID
   * @returns 激活结果
   */
  async activate(
    taskId: string,
  ): Promise<{ taskId: string; activation: 'inactive' | 'active' }> {
    const ledger = this.store.getLedgerByTaskId(taskId);
    if (!ledger) {
      throw new Error('legacyImport.errors.unknownTask');
    }
    if (ledger.state === 'deleted') {
      throw new Error('legacyImport.errors.invalidTask');
    }
    if (ledger.activation === 'active') {
      return { taskId, activation: 'active' };
    }
    const engine = this.engine();
    if (!engine) {
      throw new Error('legacyImport.errors.engineUnavailable');
    }
    this.store.markActivation(taskId, 'activating');
    try {
      await engine.activate(taskId);
      this.store.markActivation(taskId, 'active');
      return { taskId, activation: 'active' };
    } catch (error) {
      this.store.markActivation(taskId, 'inactive');
      throw error;
    }
  }

  /**
   * 等待运行结束
   * @param runId 运行标识
   */
  async waitForRun(runId: string): Promise<void> {
    await this.runningJobs.get(runId);
  }

  /**
   * 清理过期预览
   */
  private expirePreviews(): void {
    for (const [id, preview] of this.previews) {
      if (preview.dto.expiresAt <= this.now() && !preview.committedRunId) {
        this.previews.delete(id);
      }
    }
  }

  /**
   * 关闭服务并等待运行结束
   */
  async drain(): Promise<void> {
    if (this.activeRun) {
      this.cancelled.add(this.activeRun);
    }
    await Promise.allSettled(this.runningJobs.values());
    this.sources.clear();
    this.previews.clear();
    this.store.close();
  }
}

/**
 * 计算来源标识
 * @param source 来源
 * @returns 来源标识
 */
const createSourceId = (source: LegacySource): string =>
  digestBytes(`${source.root}\0${source.identity}`);
