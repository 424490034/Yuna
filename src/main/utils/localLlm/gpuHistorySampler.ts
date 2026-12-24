/**
 * 低开销显卡历史采样器：常驻单个 nvidia-smi 流式子进程，无人查看自动休眠，环形保存历史点。
 */
import { spawn } from 'node:child_process';
import { parseNvidiaSmiCsv } from './gpuMonitor';

// 历史采样点
export interface GpuHistoryPoint {
  at: number;
  index: number;
  usedMiB: number | null;
  totalMiB: number | null;
  utilPercent: number | null;
  tempC: number | null;
  powerW: number | null;
}

// 最小子进程接口（便于测试注入）
export interface SamplerChild {
  stdout?: { on: (event: 'data', cb: (chunk: unknown) => void) => void } | null;
  on: (event: 'exit' | 'error', cb: (...args: unknown[]) => void) => void;
  kill: (signal?: string) => boolean;
}

// 采样器配置
export interface GpuSamplerOptions {
  spawnImpl?: (cmd: string, args: string[]) => SamplerChild;
  maxPoints?: number;
  idleStopMs?: number;
  now?: () => number;
}

// 默认采样间隔参数（nvidia-smi 内部按毫秒循环，无需外部反复起进程）
const NVIDIA_STREAM_ARGS = [
  '--query-gpu=index,name,memory.used,memory.total,utilization.gpu,temperature.gpu,power.draw',
  '--format=csv,noheader,nounits',
  '-lms',
  '1000',
];

// 显卡历史采样器
export class GpuHistorySampler {
  // 每个 GPU 序号对应的历史环（按时间升序）
  private readonly buffers = new Map<number, GpuHistoryPoint[]>();
  // 当前常驻子进程
  private child: SamplerChild | null = null;
  // 最近被读取的时间
  private lastAccessAt = 0;
  // 跨 chunk 的半行缓存
  private lineBuffer = '';
  // 闲置检查定时器
  private timer: ReturnType<typeof setInterval> | null = null;
  // 参数
  private readonly maxPoints: number;
  private readonly idleStopMs: number;
  private readonly nowFn: () => number;
  private readonly spawnImpl: (cmd: string, args: string[]) => SamplerChild;

  constructor(options: GpuSamplerOptions = {}) {
    this.maxPoints = options.maxPoints ?? 120;
    this.idleStopMs = options.idleStopMs ?? 45_000;
    this.nowFn = options.now ?? Date.now;
    this.spawnImpl =
      options.spawnImpl ??
      ((cmd, args) => spawn(cmd, args, { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }) as unknown as SamplerChild);
  }

  // 读取指定显卡的最近 count 个历史点（触发唤醒并按需启动流式子进程）
  getHistory(gpuIndex = 0, count = 60): GpuHistoryPoint[] {
    this.touch();
    const list = this.buffers.get(gpuIndex) ?? [];
    return list.slice(Math.max(0, list.length - count));
  }

  // 手动追加一个采样点（如单进程首帧补充点，或测试直灌）
  pushPoint(point: GpuHistoryPoint): void {
    this.pushParsed({ index: point.index, usedMiB: point.usedMiB, totalMiB: point.totalMiB, utilPercent: point.utilPercent, tempC: point.tempC, powerW: point.powerW }, point.at);
  }

  // 标记活跃并确保流式进程在跑
  private touch(): void {
    this.lastAccessAt = this.nowFn();
    if (!this.child) {
      this.startStream();
    }
    if (!this.timer) {
      this.timer = setInterval(() => this.checkIdle(), 5000);
      this.timer.unref?.();
    }
  }

  // 启动常驻流式子进程
  private startStream(): void {
    this.lineBuffer = '';
    try {
      const child = this.spawnImpl('nvidia-smi', NVIDIA_STREAM_ARGS);
      this.child = child;
      child.stdout?.on('data', (chunk: unknown) => {
        this.onStdout(String(chunk));
      });
      child.on('exit', () => {
        if (this.child === child) {
          this.child = null;
        }
      });
      child.on('error', () => {
        if (this.child === child) {
          this.child = null;
        }
      });
    } catch {
      this.child = null;
    }
  }

  // 处理 stdout 增量文本（按换行切分完整行）
  private onStdout(text: string): void {
    this.lineBuffer += text;
    const lines = this.lineBuffer.split(/\r?\n/);
    this.lineBuffer = lines.pop() ?? '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const rows = parseNvidiaSmiCsv(trimmed);
      for (const row of rows) {
        this.pushParsed(row, this.nowFn());
      }
    }
  }

  // 写入单个解析点并裁剪环形长度
  private pushParsed(
    row: { index: number; usedMiB: number | null; totalMiB: number | null; utilPercent: number | null; tempC: number | null; powerW: number | null },
    at: number,
  ): void {
    const list = this.buffers.get(row.index) ?? [];
    list.push({
      at,
      index: row.index,
      usedMiB: row.usedMiB,
      totalMiB: row.totalMiB,
      utilPercent: row.utilPercent,
      tempC: row.tempC,
      powerW: row.powerW,
    });
    if (list.length > this.maxPoints) {
      list.splice(0, list.length - this.maxPoints);
    }
    this.buffers.set(row.index, list);
  }

  // 闲置超时自动停掉常驻子进程，做到无人看时零进程开销
  private checkIdle(): void {
    if (this.child && this.nowFn() - this.lastAccessAt > this.idleStopMs) {
      this.stopStream();
    }
  }

  // 停止常驻子进程但保留定时器检查
  private stopStream(): void {
    const child = this.child;
    this.child = null;
    if (child) {
      try {
        child.kill('SIGKILL');
      } catch {
        // 忽略进程退出异常
      }
    }
  }

  // 完全关闭采样器（服务退出时调用）
  dispose(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.stopStream();
  }
}

// 进程级单例（供监控路由共享，按需唤醒/休眠）
let sharedSampler: GpuHistorySampler | null = null;

// 获取共享采样器实例
export function getGpuHistorySampler(): GpuHistorySampler {
  if (!sharedSampler) {
    sharedSampler = new GpuHistorySampler();
  }
  return sharedSampler;
}
