/**
 * 本地 LLM 模块安装器。
 *
 * 职责仅限于分发清单选择、暂存目录协调、下载中心调用编排、哈希校验与激活时机控制：
 * - 传输、多镜像顺序重试、断点续传与单文件进度全部由现有下载中心（aria2DownloadToFile）负责；
 * - 模块解析、签名与清单校验通过注入的 resolveModule 端口完成；
 * - 只有文件哈希与解析端口都通过后，才把暂存目录移入最终版本目录并调用 activateModule 更新配置；
 * - 任一步失败都保留既有版本目录与既有配置，暂存目录及 .aria2 控制文件保留给下载中心续传。
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  LOCAL_LLM_ARCHS,
  LOCAL_LLM_FAULT_CODES,
  LOCAL_LLM_PLATFORMS,
  createLocalLlmFault,
  type LocalLlmDiagnosticDetail,
  type LocalLlmFaultCode,
  type LocalLlmResult,
} from '../../../shared/localLlm/contracts';
import type { DownloadTaskGroupMeta } from '../../../shared/download/taskGroup';
import {
  aria2DownloadToFile,
  DownloadCenterAbortedError,
  type Aria2DownloadProgress,
} from '../aiRuntime/downloadCenter/aria2Download';
import { ensureDownloadCenterReady } from '../aiRuntime/downloadCenter/aria2Task';
import { createDownloadGroup, withDownloadGroup } from '../aiRuntime/downloadCenter/downloadGroup';
import {
  LOCAL_LLM_MODULE_DOWNLOAD_SOURCE,
  selectLocalLlmModuleDistributionEntry,
  validateLocalLlmModuleInstallTarget,
  type LocalLlmInstalledModule,
  type LocalLlmModuleActivation,
  type LocalLlmModuleDistributionEntry,
  type LocalLlmModuleInstallerHost,
  type LocalLlmModuleInstallerOptions,
  type LocalLlmModuleInstallPhase,
  type LocalLlmModuleInstallRequest,
} from './LocalLlmModuleDistribution';

// 安装过程中可能抛出异常的步骤，用于映射稳定故障码
type LocalLlmInstallStage = 'prepare' | 'download' | 'commit' | 'resolve' | 'activate';

// 一次共享安装的在途记录
interface LocalLlmInFlightInstall {
  // 共享取消控制器，所有等待方都取消后才中止下载
  controller: AbortController;
  // 当前仍在等待结果的调用方数量
  waiters: number;
  // 共享安装是否已经结算
  settled: boolean;
  // 所有等待方共享的安装结果 promise
  promise: Promise<LocalLlmResult<LocalLlmInstalledModule>>;
  // 安装目标标识，用于取消结果
  target: Pick<LocalLlmModuleDistributionEntry, 'moduleId' | 'moduleVersion'>;
}

// 构造指定故障码的失败结果
function createFailure<T>(
  code: LocalLlmFaultCode,
  detail?: LocalLlmDiagnosticDetail,
): LocalLlmResult<T> {
  return { ok: false, fault: createLocalLlmFault({ code, detail: detail ?? null }) };
}

// 构造下载取消的失败结果
function createCancelledResult(target: {
  moduleId: string;
  moduleVersion: string;
}): LocalLlmResult<never> {
  return createFailure(LOCAL_LLM_FAULT_CODES.downloadCancelled, {
    module_id: target.moduleId,
    module_version: target.moduleVersion,
  });
}

// 判断异常是否表示下载中心任务被取消
function isDownloadCenterAbortedError(error: unknown): boolean {
  return (
    error instanceof DownloadCenterAbortedError ||
    (error instanceof Error && error.name === 'DownloadCenterAbortedError')
  );
}

// 判断目标路径是否存在，仅把 ENOENT 视为不存在
async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await fs.promises.stat(targetPath);
    return true;
  } catch (error) {
    // Node 文件系统错误码
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      return false;
    }
    throw error;
  }
}

// 分块计算文件 sha256，避免把大体积模块文件一次性读入内存
async function computeFileSha256(filePath: string): Promise<string> {
  // 当前文件的哈希上下文
  const hash = createHash('sha256');
  // 按块读取的文件流
  const stream: AsyncIterable<Buffer> = fs.createReadStream(filePath);
  for await (const chunk of stream) {
    hash.update(chunk);
  }
  return hash.digest('hex');
}

// 解析当前进程的平台与架构，超出契约支持范围时返回稳定故障
function resolveProcessHost(): LocalLlmResult<LocalLlmModuleInstallerHost> {
  // 契约允许的当前进程平台
  const platform = LOCAL_LLM_PLATFORMS.find((value) => value === process.platform);
  if (!platform) {
    return createFailure(LOCAL_LLM_FAULT_CODES.platformUnsupported, {
      reason: 'process_platform_unsupported',
    });
  }
  // 契约允许的当前进程 CPU 架构
  const arch = LOCAL_LLM_ARCHS.find((value) => value === process.arch);
  if (!arch) {
    return createFailure(LOCAL_LLM_FAULT_CODES.archUnsupported, {
      reason: 'process_arch_unsupported',
    });
  }
  return { ok: true, value: { platform, arch } };
}

// 构造成功版本的激活信息
function buildActivation(
  entry: LocalLlmModuleDistributionEntry,
  finalDir: string,
): LocalLlmModuleActivation {
  return {
    moduleId: entry.moduleId,
    moduleVersion: entry.moduleVersion,
    moduleRoot: finalDir,
    selection: { kind: 'folder', path: finalDir },
  };
}

// 本地 LLM 模块安装器
export class LocalLlmModuleInstaller {
  // 构造参数，包含受信分发清单与注入端口
  private readonly options: LocalLlmModuleInstallerOptions;
  // 规范化后的安装根目录
  private readonly installRoot: string;
  // 显式宿主信息；为空时读取当前进程
  private readonly host: LocalLlmModuleInstallerHost | null;
  // 进行中的共享安装，key 为 moduleId@moduleVersion
  private readonly inFlight = new Map<string, LocalLlmInFlightInstall>();

  constructor(options: LocalLlmModuleInstallerOptions) {
    this.options = options;
    this.installRoot = path.resolve(options.installRoot);
    this.host = options.host ?? null;
  }

  /** 读取受信分发清单条目，供管理页展示可安装的模块版本 */
  getDistributionEntries(): readonly LocalLlmModuleDistributionEntry[] {
    return this.options.distribution.entries;
  }

  /**
   * 安装受信分发清单中指定的模块版本。
   * 相同 moduleId 与 moduleVersion 的并发调用共享同一次安装；单个调用方取消只影响自身结果，
   * 所有等待方都取消后才终止共享下载。配置更新一旦开始便等待其完成，避免提交半途而废。
   */
  async install(
    request: LocalLlmModuleInstallRequest,
  ): Promise<LocalLlmResult<LocalLlmInstalledModule>> {
    // 校验请求只包含合法的模块标识与版本号
    const targetValidation = validateLocalLlmModuleInstallTarget({
      moduleId: request.moduleId,
      moduleVersion: request.moduleVersion,
    });
    if (!targetValidation.ok) {
      return targetValidation;
    }
    // 调用方传入的取消信号
    const signal = request.signal;
    if (signal?.aborted) {
      return createCancelledResult(request);
    }
    // 去重键，仅由模块标识与版本组成
    const key = `${request.moduleId}@${request.moduleVersion}`;
    // 当前进行中的共享安装
    let existing = this.inFlight.get(key);
    while (existing) {
      if (existing.controller.signal.aborted) {
        // 该次共享安装已无等待方并正在取消，先等它结算后再决定能否新建
        await existing.promise;
        if (signal?.aborted) {
          return createCancelledResult(request);
        }
        existing = this.inFlight.get(key);
        continue;
      }
      // 共享进行中的安装，调用方取消只释放自己的等待名额
      existing.waiters += 1;
      return this.waitForInFlight({ entry: existing, signal });
    }
    if (signal?.aborted) {
      return createCancelledResult(request);
    }
    // 当前进程或显式配置的宿主信息
    const host = this.resolveHost();
    if (!host.ok) {
      return host;
    }
    // 从受信分发清单中选择唯一匹配宿主与版本的条目
    const selected = selectLocalLlmModuleDistributionEntry({
      distribution: this.options.distribution,
      host: host.value,
      moduleId: request.moduleId,
      moduleVersion: request.moduleVersion,
    });
    if (!selected.ok) {
      return selected;
    }
    // 本次共享安装的取消控制器
    const controller = new AbortController();
    // 稍后指向新建共享安装记录的引用
    let inFlight: LocalLlmInFlightInstall | null = null;
    // 共享安装 promise，结算后清理去重表
    const promise = this.runInstall(selected.value, controller.signal)
      .catch(
        (): LocalLlmResult<LocalLlmInstalledModule> =>
          createFailure(LOCAL_LLM_FAULT_CODES.internalError, { stage: 'install' }),
      )
      .finally(() => {
        if (!inFlight) {
          return;
        }
        inFlight.settled = true;
        if (this.inFlight.get(key) === inFlight) {
          this.inFlight.delete(key);
        }
      });
    // 新建的共享安装记录
    const created: LocalLlmInFlightInstall = {
      controller,
      waiters: 1,
      settled: false,
      promise,
      target: selected.value,
    };
    inFlight = created;
    this.inFlight.set(key, created);
    return this.waitForInFlight({ entry: created, signal });
  }

  // 解析宿主平台与架构
  private resolveHost(): LocalLlmResult<LocalLlmModuleInstallerHost> {
    if (!this.host) {
      return resolveProcessHost();
    }
    if (!LOCAL_LLM_PLATFORMS.includes(this.host.platform)) {
      return createFailure(LOCAL_LLM_FAULT_CODES.platformUnsupported, {
        reason: 'host_platform_unsupported',
      });
    }
    if (!LOCAL_LLM_ARCHS.includes(this.host.arch)) {
      return createFailure(LOCAL_LLM_FAULT_CODES.archUnsupported, {
        reason: 'host_arch_unsupported',
      });
    }
    return { ok: true, value: this.host };
  }

  // 等待共享安装结果；调用方取消只影响自身的等待
  private waitForInFlight(input: {
    entry: LocalLlmInFlightInstall;
    signal?: AbortSignal;
  }): Promise<LocalLlmResult<LocalLlmInstalledModule>> {
    const { entry, signal } = input;
    if (!signal) {
      return entry.promise;
    }
    if (signal.aborted) {
      this.releaseWaiter(entry);
      return Promise.resolve(createCancelledResult(entry.target));
    }
    return new Promise((resolve) => {
      // 当前调用方是否已得到结果
      let finished = false;
      // 调用方取消时仅释放自己的等待名额
      const onAbort = (): void => {
        if (finished || entry.settled) {
          return;
        }
        finished = true;
        signal.removeEventListener('abort', onAbort);
        this.releaseWaiter(entry);
        resolve(createCancelledResult(entry.target));
      };
      signal.addEventListener('abort', onAbort, { once: true });
      void entry.promise.then((result) => {
        if (finished) {
          return;
        }
        finished = true;
        signal.removeEventListener('abort', onAbort);
        this.releaseWaiter(entry);
        resolve(result);
      });
    });
  }

  // 释放一个等待方；没有等待方时取消共享下载
  private releaseWaiter(entry: LocalLlmInFlightInstall): void {
    entry.waiters = Math.max(0, entry.waiters - 1);
    if (entry.waiters === 0 && !entry.settled && !entry.controller.signal.aborted) {
      entry.controller.abort();
    }
  }

  // 执行一次共享安装：下载、哈希校验、端口验证、目录提交与配置激活
  private async runInstall(
    entry: LocalLlmModuleDistributionEntry,
    signal: AbortSignal,
  ): Promise<LocalLlmResult<LocalLlmInstalledModule>> {
    // 最终版本目录：installRoot/moduleId/moduleVersion
    const finalDir = path.join(this.installRoot, entry.moduleId, entry.moduleVersion);
    // 固定下载暂存目录，便于下载中心复用 .aria2 控制文件续传
    const stagingDir = path.join(
      this.installRoot,
      '.staging',
      entry.moduleId,
      entry.moduleVersion,
    );
    // 当前所在步骤，用于把异常映射为稳定故障码
    let stage: LocalLlmInstallStage = 'prepare';
    try {
      // 已存在同名版本目录时只做验证，不覆盖也不删除既有内容
      if (await pathExists(finalDir)) {
        this.emitProgress({ entry, phase: 'validating' });
        stage = 'resolve';
        // 验证端口对既有版本目录的解析结果
        const resolved = await this.options.resolveModule({ kind: 'folder', path: finalDir });
        if (!resolved.ok) {
          return resolved;
        }
        if (signal.aborted) {
          return createCancelledResult(entry);
        }
        // 既有有效版本目录对应的激活信息
        const activation = buildActivation(entry, finalDir);
        stage = 'activate';
        this.emitProgress({ entry, phase: 'activating' });
        // 配置更新端口返回结果
        const activated = await this.options.activateModule(activation);
        if (!activated.ok) {
          return activated;
        }
        this.emitProgress({ entry, phase: 'completed' });
        return { ok: true, value: { ...activation, reusedExisting: true } };
      }

      this.emitProgress({ entry, phase: 'preparing' });
      await fs.promises.mkdir(stagingDir, { recursive: true });
      if (signal.aborted) {
        return createCancelledResult(entry);
      }

      // 本次模块安装共享的下载中心批次
      const group = createDownloadGroup({
        kind: 'local-model',
        source: LOCAL_LLM_MODULE_DOWNLOAD_SOURCE,
        title: `本地 LLM 模块 ${entry.moduleId} ${entry.moduleVersion}`,
      });
      stage = 'download';
      // 在批次上下文中顺序下载并校验所有文件
      const downloaded = await withDownloadGroup(group, () =>
        this.downloadAndVerifyFiles({ entry, stagingDir, group, signal }),
      );
      if (!downloaded.ok) {
        return downloaded;
      }
      if (signal.aborted) {
        return createCancelledResult(entry);
      }

      this.emitProgress({ entry, phase: 'validating' });
      stage = 'resolve';
      // 验证端口对暂存目录的解析结果
      const resolved = await this.options.resolveModule({ kind: 'folder', path: stagingDir });
      if (!resolved.ok) {
        return resolved;
      }
      if (signal.aborted) {
        return createCancelledResult(entry);
      }

      stage = 'commit';
      // 准备最终版本目录的父目录
      await fs.promises.mkdir(path.dirname(finalDir), { recursive: true });
      if (signal.aborted) {
        return createCancelledResult(entry);
      }
      // 验证成功后才把暂存目录移入最终版本位置
      await fs.promises.rename(stagingDir, finalDir);
      if (signal.aborted) {
        return createCancelledResult(entry);
      }

      // 成功版本对应的激活信息
      const activation = buildActivation(entry, finalDir);
      stage = 'activate';
      this.emitProgress({ entry, phase: 'activating' });
      // 配置更新端口返回结果；一旦开始提交，不再响应取消
      const activated = await this.options.activateModule(activation);
      if (!activated.ok) {
        return activated;
      }
      this.emitProgress({ entry, phase: 'completed' });
      return { ok: true, value: { ...activation, reusedExisting: false } };
    } catch (error) {
      // 配置更新端口抛出异常时统一映射为配置写入失败
      if (stage === 'activate') {
        return createFailure(LOCAL_LLM_FAULT_CODES.configWriteFailed, { stage: 'activate' });
      }
      if (signal.aborted || isDownloadCenterAbortedError(error)) {
        return createCancelledResult(entry);
      }
      switch (stage) {
        case 'resolve':
          return createFailure(LOCAL_LLM_FAULT_CODES.internalError, { stage: 'resolve' });
        default:
          return createFailure(LOCAL_LLM_FAULT_CODES.downloadFailed, { stage });
      }
    }
  }

  // 逐文件调用下载中心并校验 sha256；下载失败与取消时不清理暂存目录和控制文件
  private async downloadAndVerifyFiles(input: {
    entry: LocalLlmModuleDistributionEntry;
    stagingDir: string;
    group: DownloadTaskGroupMeta;
    signal: AbortSignal;
  }): Promise<LocalLlmResult<void>> {
    // 下载中心可能尚未在启动阶段拉起引擎；安装前显式等待其就绪，避免首个文件立即失败
    try {
      await ensureDownloadCenterReady();
    } catch {
      return createFailure(LOCAL_LLM_FAULT_CODES.downloadFailed, { stage: 'download' });
    }
    const { entry, stagingDir, group, signal } = input;
    for (let index = 0; index < entry.files.length; index += 1) {
      // 当前待下载的文件条目
      const file = entry.files[index];
      if (signal.aborted) {
        return createCancelledResult(entry);
      }
      // 当前文件在暂存目录中的落盘路径
      const dest = path.join(stagingDir, file.path);
      this.emitProgress({
        entry,
        phase: 'downloading',
        fileIndex: index,
        filePath: file.path,
        download: null,
      });
      await aria2DownloadToFile({
        urls: [...file.urls],
        dest,
        signal,
        source: LOCAL_LLM_MODULE_DOWNLOAD_SOURCE,
        group,
        onProgress: (download) => {
          this.emitProgress({
            entry,
            phase: 'downloading',
            fileIndex: index,
            filePath: file.path,
            download,
          });
        },
      });
      if (signal.aborted) {
        return createCancelledResult(entry);
      }
      this.emitProgress({
        entry,
        phase: 'verifying',
        fileIndex: index,
        filePath: file.path,
        download: null,
      });
      // 当前文件的 sha256 实际值
      let actualSha256: string;
      try {
        actualSha256 = await computeFileSha256(dest);
      } catch {
        return createFailure(LOCAL_LLM_FAULT_CODES.moduleUnreadable, {
          file_index: index,
          file_path: file.path,
          stage: 'hash',
        });
      }
      if (actualSha256 !== file.sha256) {
        // 清理本次下载的损坏文件与对应控制文件，避免下次续传复用错误内容
        await this.removeInvalidFile(dest);
        return createFailure(LOCAL_LLM_FAULT_CODES.moduleFileHashMismatch, {
          file_index: index,
          file_path: file.path,
        });
      }
    }
    return { ok: true, value: undefined };
  }

  // 删除哈希不一致的下载产物及其下载中心控制文件；不触碰任何既有版本目录
  private async removeInvalidFile(filePath: string): Promise<void> {
    try {
      await Promise.all([
        fs.promises.rm(filePath, { force: true }),
        fs.promises.rm(`${filePath}.aria2`, { force: true }),
      ]);
    } catch {
      // 清理失败不覆盖哈希不一致这一主故障，下次安装仍会由下载中心重新处理残留
    }
  }

  // 向主进程状态事件层上报安装进度；监听方异常不影响安装流程
  private emitProgress(input: {
    entry: LocalLlmModuleDistributionEntry;
    phase: LocalLlmModuleInstallPhase;
    fileIndex?: number | null;
    filePath?: string | null;
    download?: Aria2DownloadProgress | null;
  }): void {
    try {
      this.options.onProgress?.({
        moduleId: input.entry.moduleId,
        moduleVersion: input.entry.moduleVersion,
        phase: input.phase,
        fileIndex: input.fileIndex ?? null,
        fileCount: input.entry.files.length,
        filePath: input.filePath ?? null,
        download: input.download ?? null,
      });
    } catch {
      // 进度回调自身的异常不改变安装结果
    }
  }
}

// 仅从主入口再导出分发清单、进度与端口类型，便于集成方统一引用
export * from './LocalLlmModuleDistribution';
