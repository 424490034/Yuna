/**
 * 通过引擎估算端点二分查找当前显存/内存预算下能放下的最大 GPU 层数。
 */
import type {
  LocalLlmLoadRequest,
  LocalLlmResult,
  LocalLlmEstimateResponse,
} from '../../../shared/localLlm/contracts';

// 自动查找结果
export interface LocalLlmAutoGpuLayersResult {
  // 能放下的最大 GPU 层数；连 0 层都放不下时为 null
  gpuLayers: number | null;
  // 探测轮数（诊断用）
  probes: number;
}

// 搜索最大可放下层数
export async function findAutoGpuLayers(
  request: LocalLlmLoadRequest,
  estimate: (input: LocalLlmLoadRequest) => Promise<LocalLlmResult<LocalLlmEstimateResponse>>,
  maxLayers = 200,
): Promise<LocalLlmAutoGpuLayersResult> {
  let low = 0;
  let high = maxLayers;
  let best: number | null = null;
  let probes = 0;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    probes += 1;
    const result = await estimate({
      ...request,
      preset: { ...request.preset, gpuLayers: mid },
    });
    if (!result.ok) {
      throw new Error('auto_gpu_layers_failed');
    }
    if (result.value.fits) {
      best = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return { gpuLayers: best, probes };
}
