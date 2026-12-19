/**
 * localTtsReadiness dsh-matcha 分支单测：dsh 语音模型目录文件判定
 *
 * electron/logger/pipeline 依赖均按替身注入，homedir 指向临时结构隔离真实机器状态。
 *
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** transformers pipeline 替身（非 dsh 分支用） */
jest.mock('../../../inference/localVoicePipeline', () => ({
  peekTtsPipeline: jest.fn(() => null),
}));

/** GPT-SoVITS 服务替身 */
jest.mock('../../../inference/gptsovits/gptsovitsService', () => ({
  isGptSovitsTtsReady: jest.fn(() => false),
}));

/** 就绪标记目录替身（TTS_MODELS_DIR 指到临时目录） */
const mockTtsModelsDir = path.join(os.tmpdir(), `tts-ready-test-${Date.now()}`);
jest.mock('../../../inference/localModelPaths', () => ({
  TTS_MODELS_DIR: mockTtsModelsDir,
}));

import { isLocalTtsModelReady } from '../localTtsReadiness';

describe('localTtsReadiness dsh-matcha', () => {
  /** 临时 home 目录 */
  let home = '';

  beforeEach(() => {
    home = path.join(os.tmpdir(), `dsh-tts-home-${Date.now()}`);
    fs.mkdirSync(home, { recursive: true });
    jest.spyOn(os, 'homedir').mockReturnValue(home);
  });

  afterEach(() => {
    fs.rmSync(home, { recursive: true, force: true });
    jest.restoreAllMocks();
  });

  it('zh/en 任一模型文件就位即判就绪', async () => {
    const zhDir = path.join(
      home,
      '.dsh',
      'dsh-orb',
      'voice',
      'tts',
      'matcha-icefall-zh-baker',
    );
    fs.mkdirSync(zhDir, { recursive: true });
    fs.writeFileSync(path.join(zhDir, 'model-steps-3.onnx'), Buffer.alloc(8));
    await expect(isLocalTtsModelReady('dsh-matcha')).resolves.toBe(true);
  });

  it('zh/en 均缺席判未就绪', async () => {
    await expect(isLocalTtsModelReady('dsh-matcha')).resolves.toBe(false);
  });
});
