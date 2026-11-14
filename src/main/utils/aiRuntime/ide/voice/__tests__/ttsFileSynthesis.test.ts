/**
 * TTS 文件合成单测（入口 profile 分派、平台能力与 Edge 回退）
 * @jest-environment node
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { synthesizeTtsFile } from '../ttsFileSynthesis';
import type { TtsVoiceParams } from '../../../../../../shared/ide/voiceTtsSettings';

/** 构造入口 profile */
function makeProfile(engine: TtsVoiceParams['engine']): TtsVoiceParams {
  return {
    engine,
    edgeVoice: 'zh-CN-XiaoxiaoNeural',
    localTtsModel: 'mms-en',
    localTtsVoice: '',
    systemVoice: '',
    rate: null,
    volume: 100,
  };
}

/** 创建临时输出目录 */
function makeOutDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'tts-file-'));
}

describe('synthesizeTtsFile', () => {
  it('空文本直接失败', async () => {
    const result = await synthesizeTtsFile({ text: '  ', outDir: makeOutDir() });
    expect(result).toEqual({ ok: false, reason: '合成文本为空' });
  });

  it('按入口解析 profile 并调用对应引擎', async () => {
    const resolveProfile = jest.fn(() => makeProfile('system'));
    const synthSystem = jest.fn().mockResolvedValue(undefined);
    const synthEdge = jest.fn().mockResolvedValue(undefined);
    const outDir = makeOutDir();

    const result = await synthesizeTtsFile(
      { text: '你好', outDir, entry: 'onebot' },
      { resolveProfile, synthSystem, synthEdge },
    );

    expect(resolveProfile).toHaveBeenCalledWith('onebot');
    expect(synthSystem).toHaveBeenCalledWith('你好', expect.objectContaining({ engine: 'system' }), expect.stringMatching(/\.wav$/));
    expect(synthEdge).not.toHaveBeenCalled();
    expect(result.ok).toBe(true);
  });

  it('系统语音失败时回退 Edge', async () => {
    const synthSystem = jest.fn().mockRejectedValue(new Error('unsupported'));
    const synthEdge = jest.fn().mockResolvedValue(undefined);

    const result = await synthesizeTtsFile(
      { text: '你好', outDir: makeOutDir() },
      {
        resolveProfile: () => makeProfile('system'),
        synthSystem,
        synthEdge,
      },
    );

    expect(synthSystem).toHaveBeenCalledTimes(1);
    expect(synthEdge).toHaveBeenCalledTimes(1);
    expect(result.ok).toBe(true);
  });

  it('本地模型失败时回退 Edge', async () => {
    const synthLocal = jest.fn().mockRejectedValue(new Error('not ready'));
    const synthEdge = jest.fn().mockResolvedValue(undefined);

    const result = await synthesizeTtsFile(
      { text: '你好', outDir: makeOutDir() },
      {
        resolveProfile: () => makeProfile('local'),
        synthLocal,
        synthEdge,
      },
    );

    expect(synthLocal).toHaveBeenCalledTimes(1);
    expect(synthEdge).toHaveBeenCalledTimes(1);
    expect(result.ok).toBe(true);
  });

  it('Edge 失败时回退系统语音落文件', async () => {
    const synthEdge = jest.fn().mockRejectedValue(new Error('network down'));
    const synthSystem = jest.fn().mockResolvedValue(undefined);

    const result = await synthesizeTtsFile(
      { text: '你好', outDir: makeOutDir() },
      {
        resolveProfile: () => makeProfile('edge'),
        synthEdge,
        synthSystem,
      },
    );

    expect(synthEdge).toHaveBeenCalledTimes(1);
    expect(synthSystem).toHaveBeenCalledTimes(1);
    expect(result.ok).toBe(true);
  });

  it('全部引擎失败时返回组合失败原因', async () => {
    const synthSystem = jest.fn().mockRejectedValue(new Error('unsupported'));
    const synthEdge = jest.fn().mockRejectedValue(new Error('network down'));

    const result = await synthesizeTtsFile(
      { text: '你好', outDir: makeOutDir() },
      {
        resolveProfile: () => makeProfile('system'),
        synthSystem,
        synthEdge,
      },
    );

    expect(result.ok).toBe(false);
    expect(result.ok ? '' : result.reason).toContain('unsupported');
    expect(result.ok ? '' : result.reason).toContain('network down');
  });
});
