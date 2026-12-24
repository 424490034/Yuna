/**
 * 本地显存校准缓存：保存 GPU 层数扫描得到的实测显存增量，供加载表单展示。
 */
import type {
  LocalLlmCpuMoeMode,
  LocalLlmEstimateResponse,
  LocalLlmKvCacheType,
} from '../../../../../../../shared/localLlm/contracts';

// 校准存储键
// 不带 yuna 前缀，避免宿主启动时的旧 localStorage 迁移逻辑清除校准数据
const STORAGE_KEY = 'local-llm-vram-calibration-v1';

// 校准维度
export interface LocalLlmCalibrationDimensions {
  // GPU 层数
  gpuLayers: number | null | undefined;
  // KV 缓存类型
  kvCacheType?: LocalLlmKvCacheType | null;
  // 批次大小
  batchSize?: number | null;
  // CPU MoE 模式
  cpuMoeMode?: LocalLlmCpuMoeMode | null;
}

// 计算校准 key
export function buildVramCalibrationKey(
  modelId: string,
  dims: LocalLlmCalibrationDimensions,
): string {
  return [
    modelId,
    dims.gpuLayers ?? 'default',
    dims.kvCacheType ?? 'default',
    dims.batchSize ?? 'default',
    dims.cpuMoeMode ?? 'default',
  ].join('|');
}

// 读取全部校准数据
function readAll(): Record<string, number> {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}');
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return {};
    }
    const result: Record<string, number> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'number' && Number.isFinite(value)) {
        result[key] = value;
      }
    }
    return result;
  } catch {
    return {};
  }
}

// 写入一条校准数据
export function writeVramCalibration(key: string, measuredBytes: number): void {
  try {
    const all = readAll();
    all[key] = measuredBytes;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    // 存储不可用时忽略
  }
}

// 读取一条校准数据
export function readVramCalibration(key: string): number | null {
  const value = readAll()[key];
  return typeof value === 'number' ? value : null;
}

// 用本机实测显存增量替换估算中的显存部分，并重新计算 total/fits
export function applyVramCalibration(
  estimate: LocalLlmEstimateResponse,
  measuredVramBytes: number | null,
): LocalLlmEstimateResponse {
  if (measuredVramBytes === null) {
    return estimate;
  }
  const vramBytes = Math.max(0, measuredVramBytes);
  const totalBytes = Math.max(0, estimate.totalBytes - estimate.vramBytes + vramBytes);
  return {
    ...estimate,
    vramBytes,
    totalBytes,
    fits: totalBytes <= estimate.memoryBudgetBytes,
  };
}
