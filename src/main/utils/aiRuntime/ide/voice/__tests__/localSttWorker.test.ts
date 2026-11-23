/**
 * 本地 STT 下沉 worker 单测：worker 优先与失败回退主进程管线。
 *
 * @jest-environment node
 */

import * as audio from '../localSttAudio';
import { createLocalSttRuntime } from '../localSttRuntime';
import type { LocalSttContract, SttPipeline } from '../localSttContract';
import type { SttTranscribeInput } from '../../../inference/SttInferenceService';

/** 构造契约替身 */
function createContract(): LocalSttContract {
  return {
    isSttModelReady: () => true,
    getCachedSttPipeline: () => null,
    getModelRepo: () => 'test/whisper',
    getModelsDir: () => '/models',
  };
}

describe('localSttRuntime 下沉 worker', () => {
  beforeEach(() => {
    jest.spyOn(audio, 'decodeToPcm').mockResolvedValue(undefined);
    jest.spyOn(audio, 'readPcm').mockResolvedValue(new Float32Array(32));
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('worker 成功时不再走主进程管线', async () => {
    const pipeline: SttPipeline = jest.fn().mockResolvedValue({ text: 'pipeline' });
    const workerCalls: SttTranscribeInput[] = [];
    const runtime = createLocalSttRuntime({
      contract: createContract(),
      isModuleAvailable: () => true,
      loadPipeline: async () => pipeline,
      tempDir: () => '/tmp',
      transcribeOnWorker: async (input) => {
        workerCalls.push(input);
        return ' worker-text ';
      },
    });

    const text = await runtime.transcribe('/tmp/a.webm', { tier: 'base', language: 'zh' });
    expect(text).toBe('worker-text');
    expect(pipeline).not.toHaveBeenCalled();
    expect(workerCalls[0]).toMatchObject({
      modelRepo: 'test/whisper',
      modelsDir: '/models',
      language: 'zh',
    });
    expect(workerCalls[0]?.audio.length).toBe(32);
  });

  it('worker 失败时回退主进程管线', async () => {
    const pipeline: SttPipeline = jest.fn().mockResolvedValue({ text: 'pipeline-text' });
    const runtime = createLocalSttRuntime({
      contract: createContract(),
      isModuleAvailable: () => true,
      loadPipeline: async () => pipeline,
      tempDir: () => '/tmp',
      transcribeOnWorker: async () => {
        throw new Error('worker boom');
      },
    });

    const text = await runtime.transcribe('/tmp/a.webm', { tier: 'base' });
    expect(text).toBe('pipeline-text');
    expect(pipeline).toHaveBeenCalledTimes(1);
  });
});
