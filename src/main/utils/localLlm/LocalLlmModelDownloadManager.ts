/**
 * Discover 模型文件下载管理：复用下载中心执行传输，并在完成后校验 sha256。
 */
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { aria2DownloadToFile } from '../aiRuntime/downloadCenter/aria2Download';
import { ensureDownloadCenterReady } from '../aiRuntime/downloadCenter/aria2Task';
import { createDownloadGroup, withDownloadGroup } from '../aiRuntime/downloadCenter/downloadGroup';
import { recordModelOrigin, type LocalLlmModelOrigin } from './LocalLlmModelOrigins';
import { HF_ORIGIN, isHfMirrorFirst, toHfMirrorUrl } from './hfMirror';
import { modelScopeDownloadUrl } from './modelScopeSource';

// 下载状态
export type LocalLlmModelDownloadState =
  | 'queued'
  | 'downloading'
  | 'verifying'
  | 'done'
  | 'failed'
  | 'cancelled';

// 下载任务对外快照
export interface LocalLlmModelDownloadSnapshot {
  // 任务 ID
  taskId: string;
  // Hugging Face 仓库 ID
  repoId: string;
  // 仓库内文件名
  fileName: string;
  // 当前状态
  state: LocalLlmModelDownloadState;
  // 已下载字节
  loadedBytes: number;
  // 总字节（未知时为 null）
  totalBytes: number | null;
  // 失败原因代码
  error: string | null;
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
    onProgress: (loaded: number, total: number | undefined) => void;
  }) => Promise<void>;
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
}

// 计算文件 sha256
async function hashFileSha256(filePath: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(filePath)) {
    hash.update(chunk);
  }
  return hash.digest('hex');
}

// 默认依赖：复用下载中心
const defaultDeps: LocalLlmModelDownloadDeps = {
  ensureReady: ensureDownloadCenterReady,
  async download(params) {
    const group = createDownloadGroup({
      kind: 'local-model',
      source: 'ide.local-model.llm',
      title: 'Discover 模型下载',
    });
    await withDownloadGroup(group, () =>
      aria2DownloadToFile({
        urls: [params.url],
        dest: params.dest,
        signal: params.signal,
        group,
        source: 'ide.local-model.llm',
        onProgress: (progress) => params.onProgress(progress.loaded, progress.total),
      }),
    );
  },
  hashFile: hashFileSha256,
  recordOrigin: recordModelOrigin,
};

// Discover 下载管理器
export class LocalLlmModelDownloadManager {
  // 任务表
  private readonly tasks = new Map<string, DownloadTask>();
  // 依赖
  private readonly deps: LocalLlmModelDownloadDeps;

  constructor(deps: Partial<LocalLlmModelDownloadDeps> = {}) {
    this.deps = { ...defaultDeps, ...deps };
  }

  // 开始下载；已有同仓库同文件的进行中任务时直接复用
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
        task.state !== 'cancelled'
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
      dest,
      finalDest,
      replaceExisting,
      expectedSha256: input.sha256 ?? null,
      modelsDir: root,
      controller: new AbortController(),
      source,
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

  // 取消下载任务；已结束的任务返回原状态
  cancel(taskId: string): LocalLlmModelDownloadSnapshot | null {
    const task = this.tasks.get(taskId);
    if (!task) {
      return null;
    }
    if (
      task.state === 'queued' ||
      task.state === 'downloading' ||
      task.state === 'verifying'
    ) {
      task.controller.abort();
    }
    return this.snapshot(task);
  }

  // 状态对外快照（不暴露宿主路径）
  private snapshot(task: DownloadTask): LocalLlmModelDownloadSnapshot {
    return {
      taskId: task.taskId,
      repoId: task.repoId,
      fileName: task.fileName,
      state: task.state,
      loadedBytes: task.loadedBytes,
      totalBytes: task.totalBytes,
      error: task.error,
    };
  }

  // 执行下载与校验
  private async run(task: DownloadTask): Promise<void> {
    try {
      if (!task.replaceExisting && fs.existsSync(task.finalDest)) {
        throw new Error('target_exists');
      }
      await this.deps.ensureReady();
      if (task.controller.signal.aborted) {
        throw new Error('download_cancelled');
      }
      task.state = 'downloading';
      const pull = (target: string): Promise<void> =>
        this.deps.download({
          url: target,
          dest: task.dest,
          signal: task.controller.signal,
          onProgress: (loaded, total) => {
            task.loadedBytes = loaded;
            if (total !== undefined) {
              task.totalBytes = total;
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
          if (task.controller.signal.aborted || fallbackUrl === primaryUrl) {
            throw error;
          }
          await fs.promises.rm(task.dest, { force: true }).catch(() => undefined);
          await fs.promises.rm(`${task.dest}.aria2`, { force: true }).catch(() => undefined);
          await pull(fallbackUrl);
        }
      }      task.state = 'verifying';
      if (task.expectedSha256) {
        const actual = await this.deps.hashFile(task.dest);
        if (actual !== task.expectedSha256) {
          await fs.promises.rm(task.dest, { force: true });
          await fs.promises.rm(`${task.dest}.aria2`, { force: true });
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
    } catch (error) {
      if (task.controller.signal.aborted) {
        task.state = 'cancelled';
        task.error = 'download_cancelled';
      } else {
        task.state = 'failed';
        task.error = error instanceof Error ? error.message : 'download_failed';
      }
    }
  }
}
