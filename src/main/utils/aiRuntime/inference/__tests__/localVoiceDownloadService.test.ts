// info 本地语音模型下载服务测试
// info 覆盖就绪判定、删除清理、伴随仓库与镜像写入
jest.mock('electron', () => ({
  app: {
    getPath: () => `${process.env.TEMP ?? process.env.TMPDIR ?? '/tmp'}/yuan-platform-voice-test`,
  },
  BrowserWindow: { getAllWindows: () => [] },
}));

jest.mock('@huggingface/transformers', () => {
  const env = { allowRemoteModels: true, cacheDir: '', remoteHost: 'https://huggingface.co' };
  return {
    env,
    pipeline: jest.fn(),
    AutoModel: { from_pretrained: jest.fn() },
    ModelRegistry: { clear_cache: jest.fn() },
  };
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { isSttModelReady, localSttDownloadService } from '../LocalSttDownloadService';
import { localTtsDownloadService } from '../LocalTtsDownloadService';
import { STT_MODELS_DIR, TTS_MODELS_DIR } from '../localModelPaths';
import { updateLocalModelsSettings } from '../localModelSettings';

/** transformers mock 结构 */
interface MockTransformers {
  env: { allowRemoteModels: boolean; cacheDir: string; remoteHost: string };
  pipeline: jest.Mock;
  AutoModel: { from_pretrained: jest.Mock };
  ModelRegistry: { clear_cache: jest.Mock };
}

/** pipeline 初始化参数 */
interface MockPipelineOptions {
  cache_dir?: string;
  dtype?: string;
  progress_callback?: (info: Record<string, unknown>) => void;
}

/** 测试根目录 */
const TEST_ROOT = path.join(os.tmpdir(), 'yuan-platform-voice-test');

/** 读取 transformers mock */
const transformers = jest.requireMock('@huggingface/transformers') as MockTransformers;

// info 在缓存目录写入一个假权重文件
async function writeFakeWeight(cacheDir: string | undefined, repo: string): Promise<void> {
  if (!cacheDir) return;
  const dir = path.join(cacheDir, ...repo.split('/'));
  await fs.promises.mkdir(dir, { recursive: true });
  await fs.promises.writeFile(path.join(dir, 'model.onnx'), 'fake-weights');
}

describe('本地语音模型下载服务', () => {
  beforeEach(() => {
    fs.rmSync(TEST_ROOT, { recursive: true, force: true });
    updateLocalModelsSettings({ hfMirror: '' });
    transformers.env.cacheDir = '';
    transformers.env.remoteHost = 'https://huggingface.co';
    transformers.pipeline.mockReset();
    transformers.AutoModel.from_pretrained.mockReset();
    transformers.ModelRegistry.clear_cache.mockReset();
    transformers.ModelRegistry.clear_cache.mockResolvedValue({});
  });

  afterAll(() => {
    fs.rmSync(TEST_ROOT, { recursive: true, force: true });
  });

  it('STT 下载后写入标记并判定就绪，删除后清理目录', async () => {
    transformers.pipeline.mockImplementation(
      async (_task: unknown, repo: unknown, options: unknown) => {
        const opts = options as MockPipelineOptions;
        opts.progress_callback?.({ status: 'progress', file: 'model.onnx', loaded: 5, total: 10 });
        await writeFakeWeight(opts.cache_dir, String(repo));
        return { dispose: jest.fn() };
      },
    );

    localSttDownloadService.selectTier('base');
    expect(localSttDownloadService.getStatus()).toBe('not_downloaded');

    await localSttDownloadService.download();

    expect(transformers.pipeline).toHaveBeenCalledWith(
      'automatic-speech-recognition',
      'Xenova/whisper-base',
      expect.objectContaining({ dtype: 'q8', cache_dir: STT_MODELS_DIR }),
    );
    expect(localSttDownloadService.getStatus()).toBe('ready');
    expect(isSttModelReady('base')).toBe(true);
    expect(isSttModelReady('tiny')).toBe(false);

    // info 切换全局档位后，已下载的其他档位仍按自身标记判定就绪
    localSttDownloadService.selectTier('small');
    expect(isSttModelReady('base')).toBe(true);
    expect(isSttModelReady('small')).toBe(false);

    const marker = JSON.parse(
      await fs.promises.readFile(path.join(STT_MODELS_DIR, '.ready.json'), 'utf8'),
    ) as { modelId: string; bytes: number };
    expect(marker.modelId).toBe('base');
    expect(marker.bytes).toBeGreaterThan(0);

    localSttDownloadService.selectTier('base');
    const result = await localSttDownloadService.remove();
    expect(result.removed).toBe(true);
    expect(localSttDownloadService.getStatus()).toBe('not_downloaded');
    expect(fs.existsSync(path.join(STT_MODELS_DIR, '.ready.json'))).toBe(false);
    expect(transformers.ModelRegistry.clear_cache).toHaveBeenCalledWith(
      'Xenova/whisper-base',
      expect.objectContaining({ cache_dir: STT_MODELS_DIR }),
    );
  });

  it('MMS 英文 TTS 下载后写入标记并判定就绪', async () => {
    transformers.pipeline.mockImplementation(
      async (_task: unknown, repo: unknown, options: unknown) => {
        const opts = options as MockPipelineOptions;
        await writeFakeWeight(opts.cache_dir, String(repo));
        return { dispose: jest.fn() };
      },
    );

    localTtsDownloadService.selectModel('mms-en');
    await localTtsDownloadService.download();

    expect(transformers.pipeline).toHaveBeenCalledWith(
      'text-to-audio',
      'Xenova/mms-tts-eng',
      expect.objectContaining({ cache_dir: TTS_MODELS_DIR }),
    );
    expect(localTtsDownloadService.getStatus()).toBe('ready');
  });

  it('下载失败保留 error 态与已下载分片，避免重试从头开始', async () => {
    await localTtsDownloadService.reset();
    transformers.pipeline.mockImplementation(
      async (_task: unknown, repo: unknown, options: unknown) => {
        const opts = options as MockPipelineOptions;
        await writeFakeWeight(opts.cache_dir, String(repo));
        throw new Error('boom');
      },
    );

    localTtsDownloadService.selectModel('mms-en');
    await expect(localTtsDownloadService.download()).rejects.toThrow('boom');

    expect(localTtsDownloadService.getStatus()).toBe('error');
    expect(
      fs.existsSync(path.join(TTS_MODELS_DIR, 'Xenova', 'mms-tts-eng', 'model.onnx')),
    ).toBe(true);

    // info 显式重置后回到未下载态
    await localTtsDownloadService.reset();
    expect(localTtsDownloadService.getStatus()).toBe('not_downloaded');
  });

  it('下载前应用镜像设置', async () => {
    transformers.pipeline.mockImplementation(
      async (_task: unknown, _repo: unknown, options: unknown) => {
        const opts = options as MockPipelineOptions;
        await writeFakeWeight(opts.cache_dir, 'Xenova/whisper-tiny');
        return { dispose: jest.fn() };
      },
    );
    updateLocalModelsSettings({ hfMirror: 'https://hf-mirror.com' });

    localSttDownloadService.selectTier('tiny');
    await localSttDownloadService.download();

    expect(transformers.env.remoteHost).toBe('https://hf-mirror.com');
  });

  it('未知档位与未知模型被拒绝', () => {
    expect(() => localSttDownloadService.selectTier('large')).toThrow('Unknown STT tier');
    expect(() => localTtsDownloadService.selectModel('unknown')).toThrow('Unknown TTS model');
  });

  it('dsh 云端档状态恒就绪且删除空处理，不触发权重解析', async () => {
    localTtsDownloadService.selectModel('dsh-cloud');
    expect(localTtsDownloadService.getStatus()).toBe('ready');
    await expect(localTtsDownloadService.remove()).resolves.toEqual({ removed: false });
    await expect(localTtsDownloadService.reset()).resolves.toEqual({ removed: false });
  });
});
