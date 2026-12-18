/**
 * dshSpeechService 单测：官方 speechToText 契约形状、模型就绪判定、转写路由
 *
 * electron 走 jest 全局 mock（.erb/mocks/electron.cjs）；sherpa-onnx-node / ffmpeg
 * 等原生依赖不在 jest 沙箱内，转写线通过 mock localSttAudio 覆盖调用路由；
 * 全局 fetch 替身禁止真实网络（prepare 任务快速落 failed，不发起下载）。
 *
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** electron app.getPath mock（指向临时目录隔离真实 userData） */
const mockGetPath = jest.fn((_kind: string) => os.tmpdir());
jest.mock('electron', () => ({
  app: { getPath: (...args: unknown[]) => mockGetPath(...args as [string]) },
}));

/** logger 替身 */
jest.mock('../../../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn() },
}));

/** 解码线替身：decodeToPcm 落盘空 PCM、readPcm 返回固定样本 */
const mockSamples = new Float32Array([0, 0.1, -0.1]);
const mockDecodeToPcm = jest.fn(async (_src: string, dest: string) => {
  await fs.promises.writeFile(dest, Buffer.alloc(0));
});
const mockReadPcm = jest.fn(async (_path: string) => mockSamples);
jest.mock('../../../../voice/localSttAudio', () => ({
  decodeToPcm: (...args: unknown[]) => mockDecodeToPcm(...args as [string, string]),
  readPcm: (...args: unknown[]) => mockReadPcm(...args as [string]),
}));

import {
  cancelDshSpeechPreparation,
  createDshSpeechService,
  isDshAsrModelReady,
  resolveDshSenseVoiceRoot,
  transcribeWithDshStt,
} from '../dshSpeechService';

/** 按真实字节数构造假模型文件（isDshAsrModelReady 走 size 精确比较） */
function writeRealSizedModel(): void {
  const files: Array<[string, number]> = [
    ['models/sensevoice-onnx/model.int8.onnx', 239_233_841],
    ['models/sensevoice-onnx/tokens.txt', 315_894],
    ['models/silero/silero_vad.onnx', 1_807_522],
  ];
  for (const [rel, bytes] of files) {
    const dest = path.join(resolveDshSenseVoiceRoot(), rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, Buffer.alloc(bytes));
  }
}

/** 清理模型目录（用例间隔离） */
function cleanModelRoot(): void {
  fs.rmSync(resolveDshSenseVoiceRoot(), { recursive: true, force: true });
}

/** 轮询等待准备任务落定（fetch 替身立即失败，通常几十毫秒内到 failed） */
async function waitForPhase(
  read: () => string,
  expected: string,
  timeoutMs = 3000,
): Promise<void> {
  const start = Date.now();
  while (read() !== expected) {
    if (Date.now() - start > timeoutMs) {
      throw new Error(`等待 phase=${expected} 超时（当前 ${read()}）`);
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

describe('dshSpeechService 官方契约', () => {
  beforeAll(() => {
    // info 测试沙箱禁止真实网络：fetch 一律立即失败（下载任务快速落 failed）
    jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => {
        throw new Error('network disabled in tests');
      });
  });

  beforeEach(() => {
    cleanModelRoot();
    cancelDshSpeechPreparation();
  });

  afterAll(() => {
    cleanModelRoot();
    jest.restoreAllMocks();
  });

  it('snapshot 返回官方契约形状（providers 单条目 + preparation 全字段）', () => {
    const service = createDshSpeechService();
    const snap = service.snapshot();
    expect(snap.providers).toHaveLength(1);
    const provider = snap.providers[0];
    expect(provider.id).toBe('sensevoice-local');
    expect(Array.isArray(provider.downloadSources)).toBe(true);
    expect(provider.downloadSources.length).toBeGreaterThanOrEqual(1);
    expect(provider.preparation.phase).toBe('unprepared');
    expect(provider.preparation.completedBytes).toBe(0);
    expect(provider.preparation.totalBytes).toBe(241_357_257);
  });

  it('prepare 未知 providerId 忽略（官方 hard-code sensevoice-local 之外不处理）', () => {
    const service = createDshSpeechService();
    service.prepare('other-provider');
    expect(service.snapshot().providers[0].preparation.phase).toBe('unprepared');
  });

  it('cancel 在无任务时安全（不抛错）', () => {
    expect(() => cancelDshSpeechPreparation()).not.toThrow();
  });

  it('模型齐全时 isDshAsrModelReady 判就绪，prepare 幂等直接置 ready', () => {
    writeRealSizedModel();
    expect(isDshAsrModelReady()).toBe(true);
    const service = createDshSpeechService();
    service.prepare('sensevoice-local');
    expect(service.snapshot().providers[0].preparation.phase).toBe('ready');
    // info 重复 prepare 不抛错（幂等）
    expect(() => service.prepare('sensevoice-local')).not.toThrow();
    expect(service.snapshot().providers[0].preparation.phase).toBe('ready');
  });

  it('字节不齐不判就绪（size 精确匹配）', () => {
    const dest = path.join(
      resolveDshSenseVoiceRoot(),
      'models/sensevoice-onnx/model.int8.onnx',
    );
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, Buffer.alloc(239_233_841));
    // info 仅 1/3 文件就位：整体不就绪
    expect(isDshAsrModelReady()).toBe(false);
  });

  it('模型缺失时 prepare 进入 downloading，失败后落 failed', async () => {
    expect(isDshAsrModelReady()).toBe(false);
    const service = createDshSpeechService();
    service.prepare('sensevoice-local');
    // info 同步置 downloading（异步任务尚未完成）
    expect(service.snapshot().providers[0].preparation.phase).toBe('downloading');
    // info fetch 替身立即失败 → 任务落 failed
    await waitForPhase(
      () => service.snapshot().providers[0].preparation.phase,
      'failed',
    );
    // info 失败信息带原因
    expect(
      service.snapshot().providers[0].preparation.message,
    ).toContain('network disabled');
  });
});

describe('transcribeWithDshStt 转写路由', () => {
  beforeEach(() => {
    cleanModelRoot();
    jest.clearAllMocks();
  });

  it('模型未就绪抛 dsh-stt-unavailable 且不触碰解码线', async () => {
    await expect(transcribeWithDshStt('C:/nonexistent.webm')).rejects.toThrow(
      'dsh-stt-unavailable',
    );
    expect(mockDecodeToPcm).not.toHaveBeenCalled();
    expect(mockReadPcm).not.toHaveBeenCalled();
  });

  it('sherpa 依赖缺失时同样抛 dsh-stt-unavailable（宿主未装原生绑定）', async () => {
    writeRealSizedModel();
    // info jest 沙箱 require('sherpa-onnx-node') 失败 → loadRecognizer 回落 null
    await expect(transcribeWithDshStt('C:/fake.webm')).rejects.toThrow(
      'dsh-stt-unavailable',
    );
    expect(mockDecodeToPcm).not.toHaveBeenCalled();
  });
});
