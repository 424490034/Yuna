/**
 * 本机显卡指标采样：通过 nvidia-smi 读取显存、利用率、温度与功耗。
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

// 单张显卡采样行
export interface GpuSampleRow {
  index: number;
  name: string;
  usedMiB: number | null;
  totalMiB: number | null;
  utilPercent: number | null;
  tempC: number | null;
  powerW: number | null;
}

// 采样结果
export interface GpuMonitorSample {
  available: boolean;
  error: string | null;
  gpus: GpuSampleRow[];
}

// 解析 CSV 数值字段（N/A 解析为 null）
function numOrNull(value: string): number | null {
  const n = Number(value.trim());
  return Number.isFinite(n) ? n : null;
}

// 解析 nvidia-smi CSV 输出
export function parseNvidiaSmiCsv(text: string): GpuSampleRow[] {
  const rows: GpuSampleRow[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(',').map((s) => s.trim());
    if (parts.length < 7) continue;
    const index = Number(parts[0]);
    if (!Number.isFinite(index)) continue;
    rows.push({
      index,
      name: parts[1] ?? `GPU ${index}`,
      usedMiB: numOrNull(parts[2]),
      totalMiB: numOrNull(parts[3]),
      utilPercent: numOrNull(parts[4]),
      tempC: numOrNull(parts[5]),
      powerW: numOrNull(parts[6]),
    });
  }
  return rows;
}

// 采样入口（可注入执行器测试）
export async function sampleGpuMetrics(deps?: {
  exec?: (cmd: string, args: string[]) => Promise<{ stdout: string }>;
}): Promise<GpuMonitorSample> {
  const exec =
    deps?.exec ??
    (async (cmd, args) =>
      execFileAsync(cmd, args, { timeout: 3000, windowsHide: true, maxBuffer: 1024 * 1024 }));
  try {
    const { stdout } = await exec('nvidia-smi', [
      '--query-gpu=index,name,memory.used,memory.total,utilization.gpu,temperature.gpu,power.draw',
      '--format=csv,noheader,nounits',
    ]);
    const gpus = parseNvidiaSmiCsv(String(stdout));
    if (gpus.length === 0) {
      return { available: false, error: 'no_gpu_rows', gpus: [] };
    }
    return { available: true, error: null, gpus };
  } catch (error) {
    return {
      available: false,
      error: error instanceof Error ? error.message.slice(0, 80) : 'nvidia_smi_failed',
      gpus: [],
    };
  }
}
