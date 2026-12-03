import path from 'node:path';
import { parseTorrentMetadata, type TorrentFileEntry } from '../utils/torrent';
import { extractMagnetInfoHash } from './btInfoHash';
import {
  acquireBtInfoHashAdmission,
  inspectBtDuplicate,
  TorrentDuplicateConflictError,
  type BtDuplicatePolicy,
} from './btDuplicatePolicy';
import {
  assertNoBtStorageOperationOverlap,
  findBtOutputConflict,
} from './btOutputConflict';
import {
  attachBtOutputGid,
  releaseBtOutputReservation,
  reserveBtOutput,
  withBtOutputAdmission,
} from './btOutputReservation';
import {
  buildFinalAddOptions,
  buildMetadataAddOptions,
  resolveSelectedFiles,
} from './magnetMetadataOptions';
import { buildBtIndexOut, pickAvailableOutputName } from './outputNaming';
import {
  type FinalizeMagnetMetadataInput,
  type MagnetMetadataDeps,
  type MagnetMetadataFailurePayload,
  type MagnetMetadataObservedTask,
  type MagnetMetadataReadyPayload,
  type MagnetMetadataSessionSnapshot,
  type MagnetMetadataSettledPayload,
  type SubmitMagnetMetadataInput,
  type SubmitMagnetMetadataResult,
} from './magnetMetadataTypes';
import { outputPathIdentity } from './outputPathIdentity';

/** 元数据解析重试次数 */
const READ_RETRY_COUNT = 5;
/** 元数据任务消失判定时间（毫秒） */
const MISSING_GRACE_MS = 15000;

/** 内部元数据会话 */
interface MetadataSession {
  /** 元数据任务 GID */
  gid: string;
  /** 磁力链接 */
  magnetUri: string;
  /** 额外 URI */
  extraUris: string[];
  /** 保存目录 */
  saveDir: string;
  /** 元数据临时目录 */
  metadataDir: string;
  /** 种子 info hash */
  infoHash: string;
  /** 任务名称 */
  name: string;
  /** 种子 base64 */
  torrentBase64: string;
  /** 文件列表 */
  files: TorrentFileEntry[];
  /** 是否多文件任务 */
  multiFile: boolean;
  /** 原始用户选项 */
  options: Record<string, unknown>;
  /** 当前阶段 */
  phase: 'fetching' | 'ready' | 'finalizing' | 'quarantined';
  /** 创建时间 */
  createdAt: number;
  /** 截止时间 */
  deadlineAt?: number;
  /** 定时器 */
  timer?: ReturnType<typeof setTimeout>;
  /** 是否正在解析 */
  resolving: boolean;
  /** 元数据任务是否已清理 */
  metadataRemoved: boolean;
  /** 隔离清理重试次数 */
  cleanupAttempts: number;
}

/**
 * 磁力元数据会话管理器
 * 负责元数据获取、超时控制、文件选择与原地替换为 BT 任务
 */
export class MagnetMetadataManager {
  /** 会话表 */
  private readonly sessions = new Map<string, MetadataSession>();

  constructor(private readonly deps: MagnetMetadataDeps) {}

  /** 当前时间 */
  private now(): number {
    return this.deps.now?.() ?? Date.now();
  }

  /** 设置定时器 */
  private schedule(callback: () => void, delayMs: number) {
    return (this.deps.schedule ?? setTimeout)(callback, delayMs);
  }

  /** 取消定时器 */
  private cancelTimer(handle: ReturnType<typeof setTimeout> | undefined) {
    if (handle !== undefined) {
      (this.deps.cancelSchedule ?? clearTimeout)(handle);
    }
  }

  /** 记录告警 */
  private warn(message: string, error?: unknown) {
    this.deps.logWarn?.(message, error);
  }

  /**
   * 提交磁力元数据任务
   * @param input 提交输入
   * @returns 提交结果
   */
  async submit(
    input: SubmitMagnetMetadataInput,
  ): Promise<SubmitMagnetMetadataResult> {
    const settings = this.deps.getSettings();
    if (!settings.enabled) {
      return { kind: 'passthrough' };
    }
    const engine = this.deps.getEngine();
    if (!engine) {
      throw new Error('Aria2引擎客户端未初始化');
    }
    const infoHash = extractMagnetInfoHash(input.magnetUri) ?? '';
    const release = infoHash
      ? await acquireBtInfoHashAdmission(infoHash)
      : undefined;
    try {
      if (infoHash) {
        const candidates = await this.deps.getCandidates(infoHash);
        const sameHash = candidates.filter(
          (candidate) =>
            candidate.status !== 'removed' &&
            candidate.infoHash.toLowerCase() === infoHash,
        );
        const sameDir = sameHash.find(
          (candidate) =>
            outputPathIdentity(candidate.dir) ===
            outputPathIdentity(input.saveDir),
        );
        if (sameDir) {
          return { kind: 'reuse', gid: sameDir.gid };
        }
        const active = sameHash.find((candidate) => candidate.registered);
        if (active) {
          const conflict = {
            reason: 'active-info-hash' as const,
            infoHash,
            targetDir: outputPathIdentity(input.saveDir),
            existingTaskId: active.gid,
            existingTaskName: active.name,
            existingTaskStatus: active.status,
            canCreateCopy: false,
          };
          this.deps.emit('bt-duplicate-conflict', conflict);
          throw new TorrentDuplicateConflictError(conflict);
        }
      }
      const metadataDir = await this.deps.makeMetadataDir();
      let gids: string[] = [];
      try {
        gids = await engine.addUri({
          uris: [input.magnetUri, ...(input.extraUris ?? [])],
          options: buildMetadataAddOptions(input.options, metadataDir),
        });
      } catch (error) {
        await this.removeDir(metadataDir);
        throw new Error(
          `磁力链接添加失败：${(error as Error).message || '未知错误'}`,
        );
      }
      const gid = gids[0] ?? '';
      if (!gid) {
        await this.removeDir(metadataDir);
        throw new Error('磁力元数据任务未返回有效 GID');
      }
      const session: MetadataSession = {
        gid,
        magnetUri: input.magnetUri,
        extraUris: input.extraUris ?? [],
        saveDir: input.saveDir,
        metadataDir,
        infoHash,
        name: infoHash || input.magnetUri,
        torrentBase64: '',
        files: [],
        multiFile: false,
        options: { ...(input.options ?? {}) },
        phase: 'fetching',
        createdAt: this.now(),
        resolving: false,
        metadataRemoved: false,
        cleanupAttempts: 0,
      };
      session.timer = this.schedule(
        () => this.handleTimeout(gid),
        settings.timeoutSeconds * 1000,
      );
      this.sessions.set(gid, session);
      return { kind: 'metadata', gid };
    } finally {
      release?.();
    }
  }

  /**
   * 观测元数据任务状态
   * @param tasks 当前任务快照
   */
  observe(tasks: readonly MagnetMetadataObservedTask[]): void {
    for (const session of [...this.sessions.values()]) {
      if (session.phase !== 'fetching') {
        continue;
      }
      const task = tasks.find((item) => item.gid === session.gid);
      if (!task) {
        if (this.now() - session.createdAt > MISSING_GRACE_MS) {
          void this.fail(session, '磁力元数据任务已消失');
        }
        continue;
      }
      if (task.status === 'complete') {
        void this.handleReady(session);
      } else if (task.status === 'error' || task.status === 'removed') {
        void this.fail(session, '磁力元数据获取失败');
      }
    }
  }

  /**
   * 处理元数据就绪
   * @param session 元数据会话
   */
  private async handleReady(session: MetadataSession): Promise<void> {
    if (session.resolving || session.phase !== 'fetching') {
      return;
    }
    session.resolving = true;
    try {
      const bytes = await this.readTorrentWithRetry(session);
      if (!bytes) {
        throw new Error('未找到保存的种子元数据');
      }
      const metadata = parseTorrentMetadata(bytes.toString('base64'));
      if (
        session.infoHash &&
        metadata.infoHash.toLowerCase() !== session.infoHash.toLowerCase()
      ) {
        throw new Error('元数据 info hash 与磁力链接不匹配');
      }
      session.infoHash = metadata.infoHash.toLowerCase();
      session.name = metadata.name;
      session.torrentBase64 = bytes.toString('base64');
      session.files = metadata.files;
      session.multiFile = metadata.multiFile;
      session.phase = 'ready';
      this.cancelTimer(session.timer);
      session.timer = undefined;
      session.metadataRemoved = await this.removeMetadataTask(session);

      const settings = this.deps.getSettings();
      if (metadata.files.length <= 1) {
        await this.finalize({
          gid: session.gid,
          selectedFiles: metadata.files.map((file) => file.index),
          auto: true,
        });
        return;
      }
      session.deadlineAt = this.now() + settings.timeoutSeconds * 1000;
      const payload: MagnetMetadataReadyPayload = {
        gid: session.gid,
        infoHash: session.infoHash,
        name: session.name,
        saveDir: session.saveDir,
        magnetUri: session.magnetUri,
        torrentBase64: session.torrentBase64,
        files: session.files,
        multiFile: session.multiFile,
        timeoutSeconds: settings.timeoutSeconds,
        autoDownload: settings.autoDownload,
        deadlineAt: session.deadlineAt,
      };
      this.deps.emit('magnet-metadata-ready', payload);
      session.timer = this.schedule(
        () => this.handleTimeout(session.gid),
        settings.timeoutSeconds * 1000,
      );
    } catch (error) {
      await this.fail(session, (error as Error).message || '磁力元数据解析失败');
    } finally {
      session.resolving = false;
    }
  }

  /**
   * 读取保存的种子字节
   * @param session 元数据会话
   * @returns 种子字节或空
   */
  private async readTorrentWithRetry(
    session: MetadataSession,
  ): Promise<Buffer | null> {
    for (let attempt = 0; attempt < READ_RETRY_COUNT; attempt += 1) {
      const bytes = await this.deps.readTorrentFile(
        session.metadataDir,
        session.infoHash,
      );
      if (bytes && bytes.length > 0) {
        return bytes;
      }
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 150 * (attempt + 1));
      });
    }
    return null;
  }

  /**
   * 处理超时
   * @param gid 元数据任务 GID
   */
  private handleTimeout(gid: string): void {
    const session = this.sessions.get(gid);
    if (!session) {
      return;
    }
    if (session.phase === 'fetching') {
      void this.fail(session, '磁力元数据获取超时');
      return;
    }
    if (session.phase !== 'ready') {
      return;
    }
    const settings = this.deps.getSettings();
    if (!settings.autoDownload) {
      void this.cleanupAndEmitTimeout(session);
      return;
    }
    void this.finalize({
      gid: session.gid,
      selectedFiles: session.files.map((file) => file.index),
      auto: true,
    }).catch((error: unknown) => {
      void this.fail(
        session,
        (error as Error).message || '磁力文件自动下载失败',
      );
    });
  }

  /**
   * 清理超时会话并发送提示
   * @param session 元数据会话
   */
  private async cleanupAndEmitTimeout(session: MetadataSession): Promise<void> {
    await this.removeMetadataTask(session);
    this.cancelTimer(session.timer);
    this.sessions.delete(session.gid);
    await this.removeDir(session.metadataDir);
    const payload: MagnetMetadataFailurePayload = {
      gid: session.gid,
      name: session.name,
      message: '磁力元数据已就绪，但未在规定时间内选择文件，已停止元数据任务',
    };
    this.deps.emit('magnet-metadata-timeout', payload);
  }

  /**
   * 确认文件选择并替换为 BT 任务
   * @param input 确认输入
   * @returns 新任务 GID
   */
  async finalize(
    input: FinalizeMagnetMetadataInput,
  ): Promise<{ gid: string }> {
    const session = this.sessions.get(input.gid);
    if (!session) {
      throw new Error('磁力元数据任务不存在或已处理');
    }
    if (session.phase === 'finalizing') {
      throw new Error('正在处理磁力文件选择，请稍候');
    }
    if (session.phase !== 'ready') {
      throw new Error('磁力元数据尚未就绪');
    }
    const selectedFiles = resolveSelectedFiles(session.files, input.selectedFiles);
    const policy: BtDuplicatePolicy = input.duplicatePolicy ?? 'reuse';
    const saveDir = input.saveDir?.trim() || session.saveDir;
    const engine = this.deps.getEngine();
    if (!engine) {
      throw new Error('Aria2引擎客户端未初始化');
    }
    const release = await acquireBtInfoHashAdmission(session.infoHash);
    session.phase = 'finalizing';
    this.cancelTimer(session.timer);
    session.timer = undefined;
    let reservationId = '';
    try {
      const candidates = await this.deps.getCandidates(session.infoHash);
      const admission = inspectBtDuplicate(candidates, {
        infoHash: session.infoHash,
        saveDir,
        selectedFiles,
        duplicatePolicy: policy,
        excludeGid: session.gid,
      });
      if (admission.action === 'conflict') {
        this.deps.emit('bt-duplicate-conflict', admission.conflict);
        throw new TorrentDuplicateConflictError(admission.conflict);
      }
      if (admission.action === 'reuse') {
        await this.removeMetadataTask(session);
        this.sessions.delete(session.gid);
        await this.removeDir(session.metadataDir);
        this.emitSettled(session, admission.gid, Boolean(input.auto));
        return { gid: admission.gid };
      }
      const newGid = await withBtOutputAdmission(
        [saveDir],
        async () => {
          await assertNoBtStorageOperationOverlap([saveDir]);
          // 在目录准入内重新解析，避免并发确认看到过期的冲突结果
          const plan = await this.resolveOutputPlan(session, saveDir);
          await assertNoBtStorageOperationOverlap([plan.targetDir]);
          const finalPath = path.join(plan.targetDir, plan.uniqueRoot);
          reservationId = reserveBtOutput({
            gid: `pending:${session.gid}`,
            finalPath,
            infoHash: session.infoHash,
            multiFile: session.multiFile,
          });
          const removed = await this.removeMetadataTask(session);
          if (!removed) {
            throw new Error('磁力元数据任务清理失败，请稍后重试');
          }
          const options = buildFinalAddOptions(
            session.options,
            plan.targetDir,
            selectedFiles,
          );
          // info 冲突时用 index-out 重命名种子根，单文件改名、多文件换根目录
          if (plan.indexOut.length > 0) {
            options['index-out'] = plan.indexOut;
          }
          // 尽量复用元数据任务 GID，使下载列表中的任务身份保持稳定
          options.gid = session.gid;
          return engine.addTorrent({
            torrent: session.torrentBase64,
            options,
          });
        },
      );
      attachBtOutputGid(reservationId, newGid);
      try {
        this.deps.persistTorrent(session.infoHash, session.torrentBase64);
      } catch (error) {
        this.warn('持久化种子缓存失败:', error);
      }
      this.sessions.delete(session.gid);
      await this.removeDir(session.metadataDir);
      this.emitSettled(session, newGid, Boolean(input.auto));
      return { gid: newGid };
    } catch (error) {
      if (reservationId) {
        releaseBtOutputReservation(reservationId);
      }
      const current = this.sessions.get(session.gid);
      if (current) {
        current.phase = 'ready';
        this.cancelTimer(current.timer);
        const settings = this.deps.getSettings();
        current.timer = this.schedule(
          () => this.handleTimeout(current.gid),
          settings.timeoutSeconds * 1000,
        );
      }
      throw error;
    } finally {
      release?.();
    }
  }

  /**
   * 解析最终输出命名：同名时按 Chrome 风格自动加 (N)
   * @param session 元数据会话
   * @param saveDir 保存目录
   * @returns 输出命名方案
   */
  private async resolveOutputPlan(
    session: MetadataSession,
    saveDir: string,
  ): Promise<{ targetDir: string; uniqueRoot: string; indexOut: string[] }> {
    const conflict = await findBtOutputConflict(
      saveDir,
      session.name,
      session.multiFile,
    );
    if (!conflict) {
      return { targetDir: saveDir, uniqueRoot: session.name, indexOut: [] };
    }
    const uniqueRoot = await pickAvailableOutputName(
      session.name,
      async (candidate) =>
        (await findBtOutputConflict(
          saveDir,
          candidate,
          session.multiFile,
        )) !== null,
      session.multiFile ? 'folder' : 'file',
    );
    return {
      targetDir: saveDir,
      uniqueRoot,
      indexOut: buildBtIndexOut(
        uniqueRoot,
        session.files,
        session.multiFile,
        session.name,
      ),
    };
  }

  /**
   * 移除元数据任务
   * @param session 元数据会话
   * @returns 是否已确认移除
   */
  private async removeMetadataTask(
    session: MetadataSession,
  ): Promise<boolean> {
    if (session.metadataRemoved) {
      return true;
    }
    const engine = this.deps.getEngine();
    if (!engine) {
      return false;
    }
    let removed = false;
    try {
      await engine.forceRemoveTask({ gid: session.gid });
      removed = true;
    } catch (error) {
      this.warn('强制移除磁力元数据任务失败:', error);
    }
    try {
      await engine.removeTaskResult(session.gid);
      removed = true;
    } catch (error) {
      this.warn('移除磁力元数据任务结果失败:', error);
    }
    // 两个移除接口都失败时通过状态查询确认任务是否已不存在
    if (!removed && engine.tellStatus) {
      try {
        await engine.tellStatus({ gid: session.gid });
      } catch {
        removed = true;
      }
    }
    session.metadataRemoved = removed;
    return removed;
  }

  /**
   * 处理会话失败
   * @param session 元数据会话
   * @param message 失败原因
   */
  private async fail(
    session: MetadataSession,
    message: string,
  ): Promise<void> {
    if (!this.sessions.has(session.gid)) {
      return;
    }
    this.cancelTimer(session.timer);
    session.timer = undefined;
    const removed = await this.removeMetadataTask(session);
    if (!removed) {
      session.phase = 'quarantined';
      session.cleanupAttempts += 1;
      this.scheduleQuarantineRetry(session);
    } else {
      this.sessions.delete(session.gid);
      await this.removeDir(session.metadataDir);
    }
    const payload: MagnetMetadataFailurePayload = {
      gid: session.gid,
      name: session.name,
      message,
    };
    this.deps.emit('magnet-metadata-failed', payload);
  }

  /**
   * 安排隔离会话清理重试
   * @param session 元数据会话
   */
  private scheduleQuarantineRetry(session: MetadataSession): void {
    if (session.cleanupAttempts >= 3) {
      return;
    }
    session.timer = this.schedule(
      () => void this.retryQuarantineCleanup(session),
      5000,
    );
  }

  /**
   * 重试清理隔离会话
   * @param session 元数据会话
   */
  private async retryQuarantineCleanup(
    session: MetadataSession,
  ): Promise<void> {
    if (!this.sessions.has(session.gid)) {
      return;
    }
    const removed = await this.removeMetadataTask(session);
    if (removed) {
      this.sessions.delete(session.gid);
      await this.removeDir(session.metadataDir);
      return;
    }
    session.cleanupAttempts += 1;
    this.scheduleQuarantineRetry(session);
  }

  /**
   * 发送完成事件
   * @param session 元数据会话
   * @param newGid 新任务 GID
   * @param auto 是否自动完成
   */
  private emitSettled(
    session: MetadataSession,
    newGid: string,
    auto: boolean,
  ): void {
    const payload: MagnetMetadataSettledPayload = {
      gid: session.gid,
      newGid,
      auto,
    };
    this.deps.emit('magnet-metadata-settled', payload);
  }

  /**
   * 删除元数据目录
   * @param metadataDir 目录
   */
  private async removeDir(metadataDir: string): Promise<void> {
    try {
      await this.deps.removeMetadataDir(metadataDir);
    } catch (error) {
      this.warn('删除磁力元数据目录失败:', error);
    }
  }

  /**
   * 判断 GID 是否由元数据会话持有
   * @param gid 任务 GID
   * @returns 是否持有
   */
  isOwnedGid(gid: string): boolean {
    const session = this.sessions.get(gid);
    return Boolean(session && !session.metadataRemoved);
  }

  /**
   * 读取元数据会话快照
   * @param gid 任务 GID
   * @returns 会话快照或空
   */
  getSession(gid: string): MagnetMetadataSessionSnapshot | null {
    const session = this.sessions.get(gid);
    if (!session) {
      return null;
    }
    return {
      gid: session.gid,
      infoHash: session.infoHash,
      name: session.name,
      saveDir: session.saveDir,
      phase: session.phase,
      files: session.files,
      multiFile: session.multiFile,
    };
  }

  /**
   * 取消元数据会话
   * @param gid 任务 GID
   * @returns 是否存在并取消
   */
  async cancel(gid: string): Promise<boolean> {
    const session = this.sessions.get(gid);
    if (!session) {
      return false;
    }
    this.cancelTimer(session.timer);
    session.timer = undefined;
    this.sessions.delete(gid);
    await this.removeMetadataTask(session);
    await this.removeDir(session.metadataDir);
    return true;
  }

  /**
   * 重置全部会话
   * 仅清理内存定时器，不执行引擎操作
   */
  reset(): void {
    for (const session of this.sessions.values()) {
      this.cancelTimer(session.timer);
      this.deps.emit('magnet-metadata-failed', {
        gid: session.gid,
        name: session.name,
        message: '下载引擎已停止，磁力元数据任务已取消',
      });
    }
    this.sessions.clear();
  }
}
