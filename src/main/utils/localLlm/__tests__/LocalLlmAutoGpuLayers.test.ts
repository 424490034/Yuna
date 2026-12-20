/**
 * 自动 GPU 层数二分搜索测试。
 * @jest-environment node
 */
import type {
  LocalLlmEstimateResponse,
  LocalLlmLoadRequest,
  LocalLlmResult,
} from '../../../../shared/localLlm/contracts';
import { findAutoGpuLayers } from '../LocalLlmAutoGpuLayers';

const request = {
  modelId: 'model-a',
  preset: { backend: 'cuda' },
} as unknown as LocalLlmLoadRequest;

describe('findAutoGpuLayers', () => {
  it('二分查找满足 fits 的最大 GPU 层数', async () => {
    const estimate = jest.fn(async (input: LocalLlmLoadRequest) => ({
      ok: true as const,
      value: {
        fits: (input.preset.gpuLayers ?? 0) <= 10,
        backend: 'cuda',
        totalBytes: 0,
        vramBytes: 0,
        ramBytes: 0,
        memoryBudgetBytes: 0,
      } as LocalLlmEstimateResponse,
    }));
    const result = await findAutoGpuLayers(request, estimate, 200);
    expect(result.gpuLayers).toBe(10);
    expect(result.probes).toBeGreaterThan(1);
    expect(estimate.mock.calls.every((call) => typeof call[0].preset.gpuLayers === 'number')).toBe(
      true,
    );
  });

  it('连 0 层放不下时返回 null，估算失败时抛错', async () => {
    const none = await findAutoGpuLayers(
      request,
      async () =>
        ({
          ok: true as const,
          value: { fits: false } as LocalLlmEstimateResponse,
        }) as LocalLlmResult<LocalLlmEstimateResponse>,
      20,
    );
    expect(none.gpuLayers).toBeNull();
    await expect(
      findAutoGpuLayers(request, async () => ({
        ok: false as const,
        fault: { code: 'engine_unavailable', detail: null },
      })),
    ).rejects.toThrow('auto_gpu_layers_failed');
  });
});
