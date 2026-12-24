/**
 * GPU 层数扫描：依次加载候选 gpuLayers，跑简短速度测试后卸载，返回每档中位指标。
 */
import { randomUUID } from 'node:crypto';
import type {
  LocalLlmFault,
  LocalLlmGpuSweepRequest,
  LocalLlmGpuSweepRow,
  LocalLlmGpuSweepStatus,
  LocalLlmLoadRequest,
  LocalLlmSnapshot,
} from '../../../shared/localLlm/contracts';
import type { LocalLlmHttpClient } from './LocalLlmHttpClient';
import { runLocalLlmBenchmark } from './LocalLlmBenchmark';
import { sampleGpuUsedMemoryBytes } from './LocalLlmGpuMemory';

// 扫描宿主依赖（LocalLlmService 满足）
export interface LocalLlmGpuSweepHost {
  // 读取当前快照
  getSnapshot(): LocalLlmSnapshot;
  // 拉取最新实例状态
  refreshInstances(): Promise<{ snapshot: LocalLlmSnapshot; fault: LocalLlmFault | null }>;
  // 加载模型
  loadInstance(request: LocalLlmLoadRequest): Promise<{
    snapshot: LocalLlmSnapshot;
    fault: LocalLlmFault | null;
  }>;
  // 卸载实例
  unloadInstance(input: { instanceId: string; force?: boolean }): Promise<{
    snapshot: LocalLlmSnapshot;
    fault: LocalLlmFault | null;
  }>;
  // 读取引擎 HTTP 客户端
  getSupervisor(): { getHttpClient(): LocalLlmHttpClient | null };
}

// 任务内部记录
interface SweepTask extends LocalLlmGpuSweepStatus {
  // 原始请求
  request: LocalLlmGpuSweepRequest;
}

// 等待指定毫秒
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// GPU 层数扫描管理器
export class LocalLlmGpuSweepManager {
  // 任务表
  private readonly tasks = new Map<string, SweepTask>();
  // 宿主
  private readonly host: LocalLlmGpuSweepHost;
  // 显存采样器
  private readonly sampleVramBytes: () => Promise<number | null>;

  constructor(
    host: LocalLlmGpuSweepHost,
    sampleVramBytes: () => Promise<number | null> = sampleGpuUsedMemoryBytes,
  ) {
    this.host = host;
    this.sampleVramBytes = sampleVramBytes;
  }

  // 开始扫描；候选最多 8 个并由调用方校验
  start(request: LocalLlmGpuSweepRequest): LocalLlmGpuSweepStatus {
    const taskId = `sw-${randomUUID()}`;
    const kvCacheTypes = request.kvCacheTypes?.length ? request.kvCacheTypes : [null];
    const batchSizes = request.batchSizes?.length ? request.batchSizes : [null];
    const cpuMoeModes = request.cpuMoeModes?.length ? request.cpuMoeModes : [null];
    const task: SweepTask = {
      taskId,
      modelId: request.modelId,
      state: 'running',
      rows: request.candidates.flatMap((gpuLayers) =>
        kvCacheTypes.flatMap((kvCacheType) =>
          batchSizes.flatMap((batchSize) =>
            cpuMoeModes.map((cpuMoeMode) => ({
              gpuLayers,
              kvCacheType,
              batchSize,
              cpuMoeMode,
              state: 'pending' as const,
              elapsedMs: null,
              tokensPerSecond: null,
              measuredVramBytes: null,
              error: null,
            })),
          ),
        ),
      ),
      error: null,
      request,
    };
    this.tasks.set(taskId, task);
    void this.run(task);
    return this.snapshot(task);
  }

  // 读取任务状态
  get(taskId: string): LocalLlmGpuSweepStatus | null {
    const task = this.tasks.get(taskId);
    return task ? this.snapshot(task) : null;
  }

  // 对外快照
  private snapshot(task: SweepTask): LocalLlmGpuSweepStatus {
    return {
      taskId: task.taskId,
      modelId: task.modelId,
      state: task.state,
      rows: task.rows.map((row) => ({ ...row })),
      error: task.error,
    };
  }

  // 等待模型实例进入 ready 或 idle
  private async waitForReady(modelId: string, timeoutMs = 120000): Promise<LocalLlmGpuSweepRow | null> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const refreshed = await this.host.refreshInstances();
      const snapshot = refreshed.snapshot ?? this.host.getSnapshot();
      const instance = snapshot.instances.find(
        (item) => item.modelId === modelId && (item.state === 'ready' || item.state === 'idle'),
      );
      if (instance) {
        return null;
      }
      const failed = snapshot.instances.find(
        (item) => item.modelId === modelId && item.state === 'faulted',
      );
      if (failed) {
        return {
          gpuLayers: -1,
          kvCacheType: null,
          batchSize: null,
          cpuMoeMode: null,
          measuredVramBytes: null,
          state: 'failed',
          elapsedMs: null,
          tokensPerSecond: null,
          error: 'model_load_failed',
        };
      }
      await sleep(200);
    }
    return {
        gpuLayers: -1,
        kvCacheType: null,
        batchSize: null,
        cpuMoeMode: null,
        measuredVramBytes: null,
      state: 'failed',
      elapsedMs: null,
      tokensPerSecond: null,
      error: 'model_load_timeout',
    };
  }

  // 等待指定模型的实例全部消失
  private async waitUntilAbsent(modelId: string, timeoutMs = 30000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const refreshed = await this.host.refreshInstances();
      const snapshot = refreshed.snapshot ?? this.host.getSnapshot();
      if (!snapshot.instances.some((item) => item.modelId === modelId)) {
        return;
      }
      await sleep(200);
    }
  }

  // 执行扫描
  private async run(task: SweepTask): Promise<void> {
    const { request } = task;
    try {
      // 先卸载该模型已有的实例，保证每个候选都在干净状态下加载
      for (const instance of this.host
        .getSnapshot()
        .instances.filter((item) => item.modelId === request.modelId)) {
        await this.host.unloadInstance({ instanceId: instance.id, force: true });
      }
      await this.waitUntilAbsent(request.modelId);
      for (const row of task.rows) {
        row.state = 'running';
        const baselineVram = await this.sampleVramBytes();
        const loaded = await this.host.loadInstance({
          modelId: request.modelId,
          preset: {
            ...request.preset,
            gpuLayers: row.gpuLayers,
            ...(row.kvCacheType ? { kvCacheType: row.kvCacheType } : {}),
            ...(row.batchSize !== null ? { batchSize: row.batchSize } : {}),
            ...(row.cpuMoeMode ? { cpuMoeMode: row.cpuMoeMode } : {}),
          },
        });
        if (loaded.fault) {
          row.state = 'failed';
          row.error = loaded.fault.code;
          continue;
        }
        const loadError = await this.waitForReady(request.modelId);
        if (loadError) {
          row.state = 'failed';
          row.error = loadError.error;
          continue;
        }
        const afterVram = await this.sampleVramBytes();
        row.measuredVramBytes =
          afterVram !== null && baselineVram !== null
            ? Math.max(0, afterVram - baselineVram)
            : null;
        const client = this.host.getSupervisor().getHttpClient();
        const instance = this.host
          .getSnapshot()
          .instances.find(
            (item) =>
              item.modelId === request.modelId &&
              (item.state === 'ready' || item.state === 'idle'),
          );
        if (!client || !instance) {
          row.state = 'failed';
          row.error = 'model_not_ready';
          continue;
        }
        try {
          const sample = await runLocalLlmBenchmark(client, {
            modelId: request.modelId,
            ...(request.prompt ? { prompt: request.prompt } : {}),
            ...(request.maxTokens ? { maxTokens: request.maxTokens } : {}),
          });
          row.elapsedMs = sample.medianElapsedMs;
          row.tokensPerSecond = sample.medianTokensPerSecond;
          row.state = 'done';
        } catch {
          row.state = 'failed';
          row.error = 'benchmark_failed';
        }
        await this.host.unloadInstance({ instanceId: instance.id, force: false });
        await this.waitUntilAbsent(request.modelId);
      }
      task.state = 'done';
    } catch {
      task.state = 'failed';
      task.error = 'sweep_failed';
    }
  }
}
