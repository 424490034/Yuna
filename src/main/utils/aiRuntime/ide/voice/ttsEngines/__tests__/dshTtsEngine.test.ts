/**
 * dshTtsEngine 单测：模型缺失/依赖缺失错误码、合成播放链、sherpa 配置形状
 *
 * sherpa-onnx-node 为原生依赖，jest 沙箱不可加载；通过 mock node:module 的
 * createRequire 注入假 OfflineTts，播放与变速线 mock 隔离声卡与 ffmpeg。
 *
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** 播放线替身（隔离声卡） */
const mockPlay = jest.fn(async (_path: string) => undefined);
const mockStop = jest.fn();
jest.mock('../playAudio', () => ({
  playWavFile: (...args: unknown[]) => mockPlay(...args as [string]),
  stopWavPlayback: () => mockStop(),
}));

/** ffmpeg 变速替身（rate=null 直通，不触 ffmpeg） */
jest.mock('../ttsRate', () => ({
  rateToTempo: jest.fn(() => null),
  applyWavRate: jest.fn(async () => undefined),
}));

/** sherpa 假模块状态（跨用例控制模块缺失/假实例） */
const sherpaState: {
  /** require('sherpa-onnx-node') 返回值（null 模拟缺失） */
  module: Record<string, unknown> | null;
  /** 假 OfflineTts 构造参数记录 */
  configs: Array<Record<string, unknown>>;
  /** 假 generate 返回样本 */
  generated: { samples: Float32Array; sampleRate: number };
} = {
  module: null,
  configs: [],
  generated: { samples: new Float32Array([0, 0.2, -0.2]), sampleRate: 22050 },
};

/** 假 OfflineTts 类（记录构造参数并返回固定样本） */
class FakeOfflineTts {
  /** 构造参数记录 */
  readonly config: Record<string, unknown>;

  constructor(config: Record<string, unknown>) {
    this.config = config;
    sherpaState.configs.push(config);
  }

  /** 假合成：返回固定样本 */
  generate(): { samples: Float32Array; sampleRate: number } {
    return sherpaState.generated;
  }
}

// info 劫持 node:module.createRequire：jest 沙箱内 require('sherpa-onnx-node') 走替身
jest.mock('node:module', () => ({
  createRequire: jest.fn(
    () =>
      (id: string): unknown => {
        if (id === 'sherpa-onnx-node') {
          if (!sherpaState.module) {
            throw new Error("Cannot find module 'sherpa-onnx-node'");
          }
          return sherpaState.module;
        }
        throw new Error(`Cannot find module '${id}'`);
      },
  ),
}));

/** 模型假根目录（homedir spy 指向其父级） */
let ttsRoot = '';

import { createDshTtsEngine } from '../dshTtsEngine';
import type { TtsSpeakContext } from '../types';

/** 构造合成上下文（dsh-matcha 档位） */
function makeContext(text: string): TtsSpeakContext {
  return {
    text,
    profile: {
      engine: 'local',
      edgeVoice: 'zh-CN-XiaoxiaoNeural',
      localTtsModel: 'dsh-matcha',
      localTtsVoice: '',
      systemVoice: '',
      rate: null,
      volume: 100,
    },
  };
}

describe('dshTtsEngine', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    sherpaState.module = null;
    sherpaState.configs = [];
    // info 造 <tmp>/dsh-tts-home/.dsh/dsh-orb/voice/tts 结构，homedir spy 指向 home
    const home = path.join(os.tmpdir(), `dsh-tts-home-${Date.now()}`);
    ttsRoot = path.join(home, '.dsh', 'dsh-orb', 'voice', 'tts');
    fs.mkdirSync(ttsRoot, { recursive: true });
    const zhDir = path.join(ttsRoot, 'matcha-icefall-zh-baker');
    fs.mkdirSync(zhDir, { recursive: true });
    fs.writeFileSync(path.join(zhDir, 'model-steps-3.onnx'), Buffer.alloc(16));
    fs.writeFileSync(path.join(zhDir, 'tokens.txt'), Buffer.alloc(8));
    fs.writeFileSync(path.join(zhDir, 'lexicon.txt'), Buffer.alloc(8));
    fs.writeFileSync(path.join(ttsRoot, 'vocos-22khz-univ.onnx'), Buffer.alloc(16));
    jest.spyOn(os, 'homedir').mockReturnValue(home);
  });

  afterEach(() => {
    fs.rmSync(path.dirname(ttsRoot) /* home */, { recursive: true, force: true });
    jest.restoreAllMocks();
  });

  it('模型缺失抛 LOCAL_TTS_NOT_READY 且不播放（en 缺席按文本判 en 引擎）', async () => {
    // info 造英文文本：en 模型目录未建 → 缺失
    const engine = createDshTtsEngine();
    await expect(engine.speak(makeContext('hello world'))).rejects.toMatchObject({
      code: 'LOCAL_TTS_NOT_READY',
    });
    expect(mockPlay).not.toHaveBeenCalled();
  });

  it('sherpa 依赖缺失抛 LOCAL_TTS_NOT_READY（宿主未装原生绑定）', async () => {
    const engine = createDshTtsEngine();
    await expect(engine.speak(makeContext('你好'))).rejects.toMatchObject({
      code: 'LOCAL_TTS_NOT_READY',
    });
    expect(mockPlay).not.toHaveBeenCalled();
  });

  it('模型与依赖就位时合成并播放 WAV（zh 引擎走 matcha 配置）', async () => {
    sherpaState.module = { OfflineTts: FakeOfflineTts };
    const engine = createDshTtsEngine();
    await engine.speak(makeContext('本地朗读'));
    expect(mockPlay).toHaveBeenCalledTimes(1);
    // info zh 引擎配置形状：matcha + 静音缩放 + 单句上限
    expect(sherpaState.configs[0]).toMatchObject({
      model: {
        matcha: expect.objectContaining({
          numThreads: 4,
          provider: 'cpu',
          lexicon: expect.stringContaining('lexicon.txt'),
        }),
      },
      maxNumSentences: 1,
      silenceScale: 0.2,
    });
  });

  it('stop 后进行中的合成不再播放（generation 序号丢弃，speak 抛 TTS_ABORTED）', async () => {
    sherpaState.module = { OfflineTts: FakeOfflineTts };
    const engine = createDshTtsEngine();
    const first = engine.speak(makeContext('第一句'));
    engine.stop();
    // info stop 使 generation 前进：未开始的合成结果按序号丢弃，播放不发生
    await expect(first).rejects.toMatchObject({ code: 'TTS_ABORTED' });
    expect(mockPlay).not.toHaveBeenCalled();
  });
});
