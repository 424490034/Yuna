/**
 * dsh TTS 引擎：悬浮球同款 Matcha 语音合成（sherpa-onnx OfflineTts）
 *
 * 口径：
 * - 模型文件与悬浮球共用 `~/.dsh/dsh-orb/voice/tts/`（悬浮球 TTS 已下载即就绪，无需重复下载）；
 * - 中文 zh-baker / 英文 en_US-ljspeech 按文本首字符脚本自动选择引擎；
 * - 生成走 `generate()` 同步路径（主进程 Node 环境，官方 worker 的 generateAsync 分块路径
 *   为 Electron-as-Node external ArrayBuffer 规避方案，主进程无此限制）；
 * - 失败抛 TtsEngineError（LOCAL_TTS_NOT_READY / LOCAL_TTS_FAILED），由调度层回退系统语音。
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import {
  TtsEngineError,
  toErrorMessage,
  type TtsEngine,
  type TtsSpeakContext,
} from './types';
import { encodeWav } from './ttsWav';
import { applyWavRate, rateToTempo } from './ttsRate';
import { playWavFile, stopWavPlayback } from './playAudio';
import { resolveSherpaReadablePath } from '../sherpaPathAlias';

/** 悬浮球 TTS 模型根目录（悬浮球 helper 的 dshHomePath('dsh-orb', 'voice', 'tts') 落点） */
function resolveDshVoiceTtsRoot(): string {
  return path.join(os.homedir(), '.dsh', 'dsh-orb', 'voice', 'tts');
}

/** sherpa OfflineTts 最小类型面（any 禁令下按 unknown 收窄） */
interface SherpaOfflineTts {
  /** 同步合成一段文本 */
  generate: (input: { text: string; sid: number; speed: number; enableExternalBuffer?: boolean }) => {
    samples: Float32Array;
    sampleRate: number;
  };
}

/** matcha 模型配置形状 */
interface SherpaMatchaConfig {
  /** 声学模型路径 */
  acousticModel: string;
  /** 声码器路径 */
  vocoder: string;
  /** 词表路径 */
  tokens: string;
  /** 中文词典（zh-baker 提供） */
  lexicon?: string;
  /** 英文音素数据目录（en_US-ljspeech 提供） */
  dataDir?: string;
  /** 推理线程数 */
  numThreads: number;
  /** 推理提供者 */
  provider: string;
}

/** sherpa-onnx-node 模块形状（TTS 消费面） */
interface SherpaOnnxTtsModule {
  OfflineTts: new (config: {
    model: { matcha: SherpaMatchaConfig };
    maxNumSentences: number;
    silenceScale: number;
    ruleFsts?: string;
  }) => SherpaOfflineTts;
}

/** 进程级引擎缓存（zh/en 各一；加载失败置 null 不再重试） */
const cachedTts = new Map<'zh' | 'en', SherpaOfflineTts | null>();

/** 生成序号：stop 后旧的合成结果不再播放 */
let generation = 0;

/** 合成互斥（并发请求串行排队，避免 ONNX 会话并发竞争） */
let synthChain: Promise<unknown> = Promise.resolve();

/** 解析引擎语言（含 CJK 判 zh-baker，其余 en_US-ljspeech） */
function resolveLang(text: string): 'zh' | 'en' {
  return /[\u4e00-\u9fff\u3400-\u4dbf]/.test(text) ? 'zh' : 'en';
}

/**
 * 钉住宿主 ONNX Runtime（先于 sherpa 驻留进程）
 *
 * Windows 按模块名去重 DLL：宿主 onnxruntime-node binding 先加载后，
 * sherpa（ORT 1.24.4 构建）复用该驻留模块；顺序反转会导致宿主 binding
 * 加载失败。transformers 缺失时静默跳过（不影响 dsh TTS 独立可用）。
 */
function pinHostOnnxRuntime(): void {
  // info jest 环境跳过：真实 transformers 加载过重且无意义
  if (process.env.JEST_WORKER_ID) {
    return;
  }
  try {
    // info 宿主 STT/TTS 本地线同款依赖，预加载完成 ORT DLL 驻留
    createRequire(__filename)('@huggingface/transformers');
  } catch {
    // info 静默跳过：transformers 缺失不影响 dsh TTS 自身推理线
  }
}

/** 加载 sherpa-onnx-node（profile 目录优先，宿主链兜底；缺失抛 LOCAL_TTS_NOT_READY） */
function loadSherpaModule(): SherpaOnnxTtsModule {
  try {
    // info 先钉住宿主 ORT：保证「宿主先驻留」顺序，规避 DLL 按名去重的加载冲突
    pinHostOnnxRuntime();
    // info jest 环境跳过 profile 候选：~/.dsh/profiles 装有真原生绑定，测试沙箱
    //      内真加载会崩溃；宿主链候选保留（测试经 mock createRequire 缝合）
    const candidates: Array<() => NodeRequire> = [];
    if (!process.env.JEST_WORKER_ID) {
      candidates.push(() => createRequire(path.join(os.homedir(), '.dsh', 'profiles', 'package.json')));
    }
    candidates.push(() => createRequire(__filename));
    let lastError: unknown;
    for (const buildRequire of candidates) {
      try {
        return buildRequire()('sherpa-onnx-node') as SherpaOnnxTtsModule;
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new TtsEngineError(
      'LOCAL_TTS_NOT_READY',
      `sherpa-onnx 依赖缺失：${message}`,
      error,
    );
  }
}

/** 按语言加载 OfflineTts 实例（缓存复用；模型缺失置 null 恒抛未就绪） */
function loadTtsEngine(lang: 'zh' | 'en'): SherpaOfflineTts {
  const cached = cachedTts.get(lang);
  if (cached !== undefined) {
    if (cached === null) {
      throw new TtsEngineError('LOCAL_TTS_NOT_READY', `dsh TTS 模型缺失（${lang}）`);
    }
    return cached;
  }
  const root = resolveDshVoiceTtsRoot();
  const dir = path.join(
    root,
    lang === 'en' ? 'matcha-icefall-en_US-ljspeech' : 'matcha-icefall-zh-baker',
  );
  const acousticModel = path.join(dir, 'model-steps-3.onnx');
  if (!fs.existsSync(acousticModel)) {
    cachedTts.set(lang, null);
    throw new TtsEngineError(
      'LOCAL_TTS_NOT_READY',
      'dsh TTS 模型未就绪（悬浮球语音模型未下载）',
    );
  }
  const sherpa = loadSherpaModule();
  // info 全部模型路径过别名层：非 ASCII 目录（如中文用户名）经 %PUBLIC% junction
  //      透传给 sherpa 窄字符 API，避免「路径不存在」误判
  const matcha: SherpaMatchaConfig = {
    acousticModel: resolveSherpaReadablePath(acousticModel),
    vocoder: fs.existsSync(path.join(dir, 'vocoder.onnx'))
      ? resolveSherpaReadablePath(path.join(dir, 'vocoder.onnx'))
      : resolveSherpaReadablePath(path.join(root, 'vocos-22khz-univ.onnx')),
    tokens: resolveSherpaReadablePath(path.join(dir, 'tokens.txt')),
    numThreads: 4,
    provider: 'cpu',
  };
  if (lang === 'zh' && fs.existsSync(path.join(dir, 'lexicon.txt'))) {
    matcha.lexicon = resolveSherpaReadablePath(path.join(dir, 'lexicon.txt'));
  }
  if (lang === 'en' && fs.existsSync(path.join(dir, 'espeak-ng-data'))) {
    matcha.dataDir = resolveSherpaReadablePath(path.join(dir, 'espeak-ng-data'));
  }
  // info 规则 fst（日期/数字/电话归一）与 sherpa 内置 kaldifst 存在版本兼容差异：
  //      带 fst 构造失败时去掉 fst 重试，保证合成主链路可用
  const ruleFsts = ['date.fst', 'number.fst', 'phone.fst']
    .map((name) => path.join(dir, name))
    .filter((file) => fs.existsSync(file))
    .map((file) => resolveSherpaReadablePath(file));
  const buildTts = (fsts: string[]): SherpaOfflineTts =>
    new sherpa.OfflineTts({
      model: { matcha },
      maxNumSentences: 1,
      silenceScale: 0.2,
      ...(fsts.length > 0 ? { ruleFsts: fsts.join(',') } : {}),
    });
  let tts: SherpaOfflineTts;
  try {
    tts = buildTts(ruleFsts);
  } catch {
    tts = buildTts([]);
  }
  cachedTts.set(lang, tts);
  return tts;
}

/** 按文本选择引擎并同步合成 Float32 PCM */
function synthPcm(
  text: string,
  speed: number,
): { samples: Float32Array; sampleRate: number } {
  const lang = resolveLang(text);
  const tts = loadTtsEngine(lang);
  const audio = tts.generate({ text, sid: 0, speed, enableExternalBuffer: false });
  return { samples: audio.samples, sampleRate: audio.sampleRate || 22050 };
}

/**
 * 创建 dsh Matcha TTS 引擎（官方悬浮球同款模型与合成参数）
 *
 * @returns TtsEngine（speak/stop；prepare/discardPrepared 未实现由调度层跳过）
 */
export function createDshTtsEngine(): TtsEngine {
  return {
    /** 生成并播放一段文本 */
    async speak(context: TtsSpeakContext): Promise<void> {
      const text = context.text.trim();
      if (!text) {
        return;
      }
      const current = generation + 1;
      generation = current;
      const { profile } = context;
      const baseName = `dsh-tts-${randomUUID()}`;
      const rawPath = path.join(os.tmpdir(), `${baseName}-raw.wav`);
      const filePath = path.join(os.tmpdir(), `${baseName}.wav`);
      try {
        // info profile.rate → 合成 speed（悬浮球 speed 同语义）；rate 缺席用模型原速
        const tempo = rateToTempo(profile.rate);
        const modelSpeed = tempo === null ? 1 : tempo;
        // info 串行排队合成（ONNX 会话非并发安全）
        const run = (): Promise<{ samples: Float32Array; sampleRate: number }> =>
          Promise.resolve().then(() => synthPcm(text, modelSpeed));
        const rendered = (await (synthChain.then(run, run) as Promise<{
          samples: Float32Array;
          sampleRate: number;
        }>));
        synthChain = Promise.resolve();
        if (current !== generation) {
          throw new TtsEngineError('TTS_ABORTED', '朗读已中断');
        }
        await fs.promises.writeFile(rawPath, encodeWav(rendered.samples, rendered.sampleRate));
        // info 语速非 0 时用 ffmpeg atempo 变速（保持音高），未设置直接播放原始 wav
        const playbackPath = tempo === null ? rawPath : filePath;
        if (tempo !== null) {
          await applyWavRate(rawPath, filePath, profile.rate);
        }
        if (current !== generation) {
          throw new TtsEngineError('TTS_ABORTED', '朗读已中断');
        }
        await playWavFile(playbackPath);
      } catch (error) {
        if (error instanceof TtsEngineError) {
          throw error;
        }
        throw new TtsEngineError(
          'LOCAL_TTS_FAILED',
          `dsh 语音合成失败：${toErrorMessage(error)}`,
          error,
        );
      } finally {
        for (const file of [rawPath, filePath]) {
          await fsp.rm(file, { force: true }).catch(() => undefined);
        }
      }
    },
    /** 终止播放（推理本身不可中断，靠序号丢弃结果） */
    stop(): void {
      generation += 1;
      stopWavPlayback();
    },
  };
}
