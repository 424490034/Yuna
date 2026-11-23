/**
 * 本地 STT 预览滑窗单测：尾部截取与运行时接线。
 *
 * @jest-environment node
 */

import * as audio from '../localSttAudio';
import { createLocalSttRuntime } from '../localSttRuntime';
import { trimPcmWindowTail } from '../localSttAudio';
import type { LocalSttContract, SttPipeline } from '../localSttContract';

/** 构造契约替身 */
function createContract(): LocalSttContract {
  return {
    isSttModelReady: () => true,
    getCachedSttPipeline: () => null,
    getModelRepo: () => 'test/whisper',
    getModelsDir: () => '/models',
  };
}

describe('trimPcmWindowTail', () => {
  it('只保留尾部窗口采样', () => {
    const pcm = new Float32Array([1, 2, 3, 4, 5]);
    const trimmed = trimPcmWindowTail(pcm, 3, 1000);
    expect(Array.from(trimmed)).toEqual([3, 4, 5]);
  });

  it('窗口非正数或长度不足时原样返回', () => {
    const pcm = new Float32Array([1, 2]);
    expect(trimPcmWindowTail(pcm, 0, 1000)).toBe(pcm);
    expect(trimPcmWindowTail(pcm, undefined, 1000)).toBe(pcm);
    expect(trimPcmWindowTail(pcm, 10_000, 1000)).toBe(pcm);
  });
});

describe('localSttRuntime 预览滑窗接线', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('传入 windowMs 时推理只收到尾部窗口；不传时收到全量', async () => {
    const pcm = new Float32Array(100);
    jest.spyOn(audio, 'decodeToPcm').mockResolvedValue(undefined);
    jest.spyOn(audio, 'readPcm').mockResolvedValue(pcm);
    const calls: Float32Array[] = [];
    const pipeline: SttPipeline = async (input) => {
      calls.push(input);
      return { text: 'ok' };
    };
    const runtime = createLocalSttRuntime({
      contract: createContract(),
      isModuleAvailable: () => true,
      loadPipeline: async () => pipeline,
      tempDir: () => '/tmp',
    });

    // info 1ms @16kHz = 16 采样窗口
    await runtime.transcribe('/tmp/a.webm', { tier: 'base', windowMs: 1 });
    expect(calls[0]?.length).toBe(16);
    await runtime.transcribe('/tmp/a.webm', { tier: 'base' });
    expect(calls[1]?.length).toBe(100);
  });
});
