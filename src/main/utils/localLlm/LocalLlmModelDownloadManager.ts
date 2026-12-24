/**
 * Discover 模型文件下载管理：支持原生暂停/继续、断点恢复、速度与剩余时间上报及 sha256 校验。
 */
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  DownloadCenterAbortedError,
  ensureDownloadCenterReady,
  startAria2Task,
  waitForTask,
} from '../aiRuntime/downloadCenter/aria2Task';
import { recordModelOrigin, type LocalLlmModelOrigin } from './LocalLlmModelOrigins';
import { HF_ORIGIN, isHfMirrorFirst, toHfMirrorUrl } from './hfMirror';
import { modelScopeDownloadUrl } from './modelScopeSource';

// 下载状态
export type LocalLlmModelDownloadState =
  | 'queued'
  | 'downloading'
  | 'paused'
  | 'verifying'
  | 'done'
  | 'failed'
  | 'cancelled';

// 下载任务对外快照
export interface LocalLlmModelDownloadSnapshot {
  // 任务 ID
  taskId: string;
  // 仓库 ID
  repoId: string;
  // 仓库内文件名
  fileName: string;
  // 当前状态（含暂停态 paused）
  state: LocalLlmModelDownloadState;
  // 已下载字节
  loadedBytes: number;
  // 总字节（未知时为 null）
  totalBytes: number | null;
  // 失败原因代码
  error: string | null;
  // 实时下载速度（字节/秒）
  bytesPerSecond?: number;
  // 预计剩余秒数
  etaSeconds?: number | null;
  // 创建时间戳
  createdAt?: number;
}

// 下载依赖（测试可注入）
export interface LocalLlmModelDownloadDeps {
  // 等待下载中心就绪
  ensureReady: () => Promise<unknown>;
  // 下载到目标路径
  download: (params: {
    url: string;
    dest: string;
    signal: AbortSignal;
    onProgress: (loaded: number, total: number | undefined, speedBps?: number, etaSec?: number) => void;
    onGid?: (gid: string) => void;
  }) => Promise<void>;
  // 暂停 aria2 任务（原生保留断点）
  pauseAria: (gid: string) => Promise<unknown>;
  // 恢复 aria2 任务
  resumeAria: (gid: string) => Promise<unknown>;
  // 计算文件 sha256
  hashFile: (filePath: string) => Promise<string>;
  // 记录下载来源
  recordOrigin: (modelsDir: string, origin: LocalLlmModelOrigin) => Promise<void>;
}

// 任务内部记录
interface DownloadTask extends LocalLlmModelDownloadSnapshot {
  // 目标路径
  dest: string;
  // 最终目标路径（更新时 dest 是 .update 临时文件）
  finalDest: string;
  // 是否替换已存在的文件（模型更新）
  replaceExisting: boolean;
  // 期望 sha256
  expectedSha256: string | null;
  // 模型目录根
  modelsDir: string;
  // 取消控制器
  controller: AbortController;
  // 下载来源
  source: 'huggingface' | 'modelscope';
  // 是否处于用户主动暂停中
  paused: boolean;
  // aria2 任务 GID
  gid: string | null;
  // 是否允许对已有断点文件续传（重试/继续时使用）
  allowPartialResume: boolean;
}

// 任务列表上限
const MAX_LIST_TASKS = 50;

// 计算文件 sha256
async function hashFileSha256(filePath: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(filePath)) {
    hash.update(chunk);
  }
  return hash.digest('hex');
}

// 动态读取 aria2 RPC 客户端（延迟加载避免启动期依赖）
async function getAriaEngine(): Promise<{
  pauseTask: (p: { gid: string }) => Promise<unknown>;
  resumeTask: (p: { gid: string }) => Promise<unknown>;
} | null> {
  const { Aria2Application } = await import('../aria2/Aria2Application');
  return Aria2Application.engineClient as unknown as ReturnType<typeof getAriaEngine> extends Promise<infer R> ? R : never;
}

// 默认依赖：直接驱动 aria2 任务，异常/取消时不删除断点控制文件以支持续传
const defaultDeps: LocalLlmModelDownloadDeps = {
  ensureReady: ensureDownloadCenterReady,
  async download(params) {
    const dir = path.dirname(params.dest);
    const out = path.basename(params.dest);
    await fs.promises.mkdir(dir, { recursive: true });
    // 有半成品但无 .aria2 控制文件时属于残缺孤立文件，清掉后由 aria2 重新拉取；有控制文件则断点续传
    if (
      fs.existsSync(params.dest) &&
      !fs.existsSync(`${params.dest}.aria2`)
    ) {
      await fs.promises.rm(params.dest, { force: true }).catch(() => undefined);
    }
    const { engine, gid } = await startAria2Task({
      url: params.url,
      dir,
      out,
      source: 'ide.local-model.llm',
    });
    params.onGid?.(gid);
    const snapshot = await waitForTask({
      engine,
      gid,
      signal: params.signal,
      onProgress: (progress) => {
        params.onProgress(progress.loaded, progress.total, progress.bytesPerSecond, progress.etaSeconds);
      },
    });
    const stat = await fs.promises.stat(params.dest);
    if (!stat.isFile() || stat.size === 0) {
      throw new Error('下载文件为空');
    }
    params.onProgress(snapshot.loaded || stat.size, snapshot.total || stat.size, 0);
  },
  async pauseAria(gid) {
    const engine = await getAriaEngine();
    await engine?.pauseTask({ gid });
  },
  async resumeAria(gid) {
    const engine = await getAriaEngine();
    await engine?.resumeTask({ gid });
  },
  hashFile: hashFileSha256,
  recordOrigin: recordModelOrigin,
};

// 本地模型下载管理器
export class LocalLlmModelDownloadManager {
  // 任务表
  private readonly tasks = new Map<string, DownloadTask>();
  // 依赖
  private readonly deps: LocalLlmModelDownloadDeps;

  constructor(deps: Partial<LocalLlmModelDownloadDeps> = {}) {
    this.deps = { ...defaultDeps, ...deps };
  }

  // 开始下载；已有同仓库同文件的进行中（含暂停）任务时直接复用
  start(input: {
    repoId: string;
    fileName: string;
    modelsDir: string;
    sha256?: string | null;
    sizeBytes?: number | null;
    // 更新已存在的同名模型文件
    replaceExisting?: boolean;
    // 下载来源（默认 huggingface）
    source?: 'modelscope';
  }): LocalLlmModelDownloadSnapshot {
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(input.repoId)) {
      throw new Error('invalid_download_target');
    }
    const segments = input.fileName.split('/');
    if (
      !input.fileName.toLowerCase().endsWith('.gguf') ||
      segments.some((segment) => !segment || segment === '.' || segment === '..' || segment.includes('\\'))
    ) {
      throw new Error('invalid_download_target');
    }
    const root = path.resolve(input.modelsDir);
    const finalDest = path.resolve(root, ...input.repoId.split('/'), ...segments);
    if (!finalDest.startsWith(`${root}${path.sep}`)) {
      throw new Error('invalid_download_target');
    }
    const replaceExisting = input.replaceExisting === true;
    const source = input.source === 'modelscope' ? 'modelscope' : 'huggingface';
    const dest = replaceExisting ? `${finalDest}.update` : finalDest;
    for (const task of this.tasks.values()) {
      if (
        task.repoId === input.repoId &&
        task.fileName === input.fileName &&
        task.state !== 'done' &&
        task.state !== 'failed' &&
        task.state !== 'cancelled' &&
        !(task.state === 'paused' && task.allowPartialResume)
      ) {
        return this.snapshot(task);
      }
    }
    const task: DownloadTask = {
      taskId: `dl-${randomUUID()}`,
      repoId: input.repoId,
      fileName: input.fileName,
      state: 'queued',
      loadedBytes: 0,
      totalBytes: input.sizeBytes ?? null,
      error: null,
      bytesPerSecond: 0,
      etaSeconds: null,
      createdAt: Date.now(),
      dest,
      finalDest,
      replaceExisting,
      expectedSha256: input.sha256 ?? null,
      modelsDir: root,
      controller: new AbortController(),
      source,
      paused: false,
      gid: null,
      allowPartialResume: false,
    };
    this.tasks.set(task.taskId, task);
    void this.run(task);
    return this.snapshot(task);
  }

  // 读取任务状态
  get(taskId: string): LocalLlmModelDownloadSnapshot | null {
    const task = this.tasks.get(taskId);
    return task ? this.snapshot(task) : null;
  }

  // 列出全部任务（最新创建在前）
  list(): LocalLlmModelDownloadSnapshot[] {
    return [...this.tasks.values()]
      .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
      .slice(0, MAX_LIST_TASKS)
      .map((task) => this.snapshot(task));
  }

  // 原生暂停下载（保留 aria2 断点控制文件，不中断内存任务）
  pause(taskId: string): LocalLlmModelDownloadSnapshot | null {
    const task = this.tasks.get(taskId);
    if (!task) {
      return null;
    }
    if ((task.state === 'queued' || task.state === 'downloading') && !task.paused) {
      task.paused = true;
      task.bytesPerSecond = 0;
      task.etaSeconds = null;
      if (task.gid) {
        void this.deps.pauseAria(task.gid).catch(() => undefined);
      }
    }
    return this.snapshot(task);
  }

  // 继续下载：原生暂停则恢复；失败/取消/暂停中断则带着断点标记重新拉起任务
  resume(taskId: string): LocalLlmModelDownloadSnapshot | null {
    const task = this.tasks.get(taskId);
    if (!task) {
      return null;
    }
    if (task.paused && (task.state === 'downloading' || task.state === 'queued')) {
      task.paused = false;
      if (task.gid) {
        void this.deps.resumeAria(task.gid).catch(() => undefined);
      }
      return this.snapshot(task);
    }
    if (task.state === 'failed' || task.state === 'cancelled' || task.state === 'paused') {
      task.paused = false;
      task.state = 'queued';
      task.error = null;
      task.allowPartialResume = true;
      task.bytesPerSecond = 0;
      task.etaSeconds = null;
      task.controller = new AbortController();
      task.gid = null;
      void this.run(task);
    }
    return this.snapshot(task);
  }

  // 取消下载任务；已结束的任务返回原状态
  cancel(taskId: string): LocalLlmModelDownloadSnapshot | null {
    const task = this.tasks.get(taskId);
    if (!task) {
      return null;
    }
    if (task.state === 'paused' || task.state === 'queued' || task.state === 'downloading' || task.state === 'verifying') {
      task.paused = false;
      task.controller.abort();
      if (task.gid) {
        void this.deps.resumeAria(task.gid).catch(() => undefined);
      }
    }
    return this.snapshot(task);
  }

  // 状态对外快照（不暴露宿主路径）
  private snapshot(task: DownloadTask): LocalLlmModelDownloadSnapshot {
    const visibleState: LocalLlmModelDownloadState =
      task.paused && (task.state === 'downloading' || task.state === 'queued') ? 'paused' : task.state;
    return {
      taskId: task.taskId,
      repoId: task.repoId,
      fileName: task.fileName,
      state: visibleState,
      loadedBytes: task.loadedBytes,
      totalBytes: task.totalBytes,
      error: task.error,
      bytesPerSecond: visibleState === 'downloading' ? task.bytesPerSecond ?? 0 : 0,
      etaSeconds: visibleState === 'downloading' ? task.etaSeconds ?? null : null,
      createdAt: task.createdAt,
    };
  }

  // 执行下载与校验
  private async run(task: DownloadTask): Promise<void> {
    try {
      if (!task.replaceExisting && fs.existsSync(task.finalDest)) {
        // 仅当允许续传且存在 .aria2 断点控制文件时放行已有半成品，否则拒绝覆盖已有完整文件
        if (!task.allowPartialResume || !fs.existsSync(`${task.dest}.aria2`)) {
          throw new Error('target_exists');
        }
        // 同步磁盘已有的断点字节作为初始进度
        task.loadedBytes = fs.statSync(task.dest).size;
      }
      await this.deps.ensureReady();
      if (task.controller.signal.aborted) {
        throw new Error('download_cancelled');
      }
      if (!task.paused) {
        task.state = 'downloading';
      }
      const pull = (target: string): Promise<void> =>
        this.deps.download({
          url: target,
          dest: task.dest,
          signal: task.controller.signal,
          onGid: (gid) => {
            task.gid = gid;
          },
          onProgress: (loaded, total, speedBps, etaSec) => {
            task.loadedBytes = loaded;
            if (total !== undefined) {
              task.totalBytes = total;
            }
            if (!task.paused) {
              task.bytesPerSecond = speedBps ?? 0;
              task.etaSeconds = etaSec ?? null;
            }
          },
        });

      // ModelScope 源走其固定下载地址；HuggingFace 源按优先级先主后回退
      if (task.source === 'modelscope') {
        await pull(modelScopeDownloadUrl(task.repoId, task.fileName));
      } else {
        const url = `${HF_ORIGIN}/${task.repoId}/resolve/main/${task.fileName
          .split('/')
          .map((part) => encodeURIComponent(part))
          .join('/')}`;
        const mirrorFirst = isHfMirrorFirst();
        const primaryUrl = mirrorFirst ? toHfMirrorUrl(url) : url;
        const fallbackUrl = mirrorFirst ? url : toHfMirrorUrl(url);
        try {
          await pull(primaryUrl);
        } catch (error) {
          // 用户暂停或取消时不做镜像切换重试，保留断点
          if (task.controller.signal.aborted || task.paused || fallbackUrl === primaryUrl) {
            throw error;
          }
          // 切换镜像时保留已下载的断点文件与 .aria2，由 aria2 continue=true 直接续传
          await pull(fallbackUrl);
        }
      }
      // 若拉取结束时任务仍处于暂停标记（极端情况），按完成前状态继续校验即可
      task.paused = false;
      task.state = 'verifying';
      task.bytesPerSecond = 0;
      if (task.expectedSha256) {
        const actual = await this.deps.hashFile(task.dest);
        if (actual !== task.expectedSha256) {
          await fs.promises.rm(task.dest, { force: true });
          await fs.promises.rm(`${task.dest}.aria2`, { force: true });
          // 哈希不一致的损坏文件绝不允许续传
          task.allowPartialResume = false;
          throw new Error('hash_mismatch');
        }
      }
      if (task.replaceExisting) {
        const backup = `${task.finalDest}.backup`;
        await fs.promises.rm(backup, { force: true });
        const hasExisting = fs.existsSync(task.finalDest);
        if (hasExisting) {
          await fs.promises.rename(task.finalDest, backup);
        }
        try {
          await fs.promises.rename(task.dest, task.finalDest);
        } catch (error) {
          if (hasExisting) {
            await fs.promises.rename(backup, task.finalDest).catch(() => undefined);
          }
          throw error;
        }
        await fs.promises.rm(backup, { force: true }).catch(() => undefined);
      }
      await this.deps
        .recordOrigin(task.modelsDir, {
          repoId: task.repoId,
          fileName: task.fileName,
          sha256: task.expectedSha256,
          sizeBytes: task.totalBytes,
          downloadedAt: Date.now(),
        })
        .catch(() => undefined);
      task.state = 'done';
      task.bytesPerSecond = 0;
      task.etaSeconds = 0;
    } catch (error) {
      task.paused = false;
      task.bytesPerSecond = 0;
      if (task.controller.signal.aborted || error instanceof DownloadCenterAbortedError) {
        task.state = 'cancelled';
        task.error = 'download_cancelled';
      } else {
        task.state = 'failed';
        task.error = error instanceof Error ? error.message : 'download_failed';
      }
    }
  }
}
