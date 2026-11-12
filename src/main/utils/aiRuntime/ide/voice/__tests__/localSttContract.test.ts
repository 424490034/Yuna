/**
 * localSttContract 契约导出单测
 * 覆盖下载服务契约导出、契约解析、可用性判定与未就绪转写报错
 * @jest-environment node
 */
jest.mock('electron', () => ({
  app: {
    getAppPath: () => process.cwd(),
    getPath: () => `${process.env.TEMP ?? process.env.TMPDIR ?? '/tmp'}/yuan-platform-stt-contract-test`,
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

import {
  getCachedSttPipeline,
  isSttModelReady,
  localSttDownloadService,
} from '../../../inference/LocalSttDownloadService';
import { STT_MODELS_DIR } from '../../../inference/localModelPaths';
import { resolveLocalSttContract } from '../localSttContract';
import { isLocalSttAvailable, transcribeWithLocalStt } from '../localSttRuntime';
import type { LocalSttTier } from '../../../../../../shared/ide/localVoiceModels';

/** transformers 替身形状 */
interface MockTransformers {
  /** 运行环境 */
  env: { allowRemoteModels: boolean; cacheDir: string; remoteHost: string };
  /** pipeline 工厂 */
  pipeline: jest.Mock;
  /** 模型加载器 */
  AutoModel: { from_pretrained: jest.Mock };
  /** 缓存清理器 */
  ModelRegistry: { clear_cache: jest.Mock };
}

/** pipeline 初始化参数 */
interface MockPipelineOptions {
  /** 缓存目录 */
  cache_dir?: string;
}

/** 测试根目录 */
const TEST_ROOT = path.join(os.tmpdir(), 'yuan-platform-stt-contract-test');

/** 读取 transformers 替身 */
const transformers = jest.requireMock<MockTransformers>('@huggingface/transformers');

/** 在缓存目录写入假权重文件 */
async function writeFakeWeight(cacheDir: string | undefined, repo: string): Promise<void> {
  if (!cacheDir) return;
  const dir = path.join(cacheDir, ...repo.split('/'));
  await fs.promises.mkdir(dir, { recursive: true });
  await fs.promises.writeFile(path.join(dir, 'model.onnx'), 'fake-weights');
}

describe('LocalSttDownloadService 契约导出', () => {
  beforeEach(() => {
    fs.rmSync(TEST_ROOT, { recursive: true, force: true });
    transformers.pipeline.mockReset();
    transformers.pipeline.mockImplementation(
      async (_task: unknown, repo: unknown, options: unknown) => {
        const opts = options as MockPipelineOptions;
        await writeFakeWeight(opts.cache_dir, String(repo));
        return { dispose: jest.fn() };
      },
    );
    localSttDownloadService.selectTier('base');
  });

  afterAll(() => {
    fs.rmSync(TEST_ROOT, { recursive: true, force: true });
  });

  it('未下载时未就绪且无缓存管线', () => {
    expect(isSttModelReady('base')).toBe(false);
    expect(isSttModelReady('tiny')).toBe(false);
    expect(getCachedSttPipeline('base')).toBeNull();
  });

  it('下载完成后就绪并暴露缓存管线', async () => {
    await localSttDownloadService.download();
    expect(isSttModelReady('base')).toBe(true);
    expect(isSttModelReady('small')).toBe(false);
    expect(getCachedSttPipeline('base')).not.toBeNull();
    expect(getCachedSttPipeline('tiny')).toBeNull();
  });

  it('当前档位与查询档位不一致时未就绪', async () => {
    await localSttDownloadService.download();
    localSttDownloadService.selectTier('small');
    expect(isSttModelReady('base')).toBe(false);
    expect(isSttModelReady('small')).toBe(false);
    localSttDownloadService.selectTier('base');
  });
});

describe('resolveLocalSttContract 契约解析', () => {
  beforeEach(async () => {
    fs.rmSync(TEST_ROOT, { recursive: true, force: true });
    localSttDownloadService.selectTier('base');
    await localSttDownloadService.remove();
  });

  afterAll(() => {
    fs.rmSync(TEST_ROOT, { recursive: true, force: true });
  });

  it('服务导出齐全时契约非 null 且档位仓库可解析', () => {
    const contract = resolveLocalSttContract();
    expect(contract.getModelRepo('base')).toBe('Xenova/whisper-base');
    expect(contract.getModelsDir()).toBe(STT_MODELS_DIR);
  });

  it('模型就绪时契约与可用性判定为真', async () => {
    await localSttDownloadService.download();
    const contract = resolveLocalSttContract();
    expect(contract.isSttModelReady('base')).toBe(true);
    expect(contract.isSttModelReady('tiny')).toBe(false);
    expect(isLocalSttAvailable('base')).toBe(true);
  });

  it('未下载时不可用且转写抛 LOCAL_STT_NOT_READY', async () => {
    expect(isLocalSttAvailable('base')).toBe(false);
    await expect(
      transcribeWithLocalStt('/tmp/in.webm', { tier: 'base' as LocalSttTier }),
    ).rejects.toMatchObject({ code: 'LOCAL_STT_NOT_READY' });
  });
});
