/**
 * dshSpeechService - 宿主实现官方 harness `speechToText` 服务
 *
 * 官方契约（悬浮球 helper `officialAsrFrom(ctx.get('speechToText'))` 消费面）：
 *   prepare(providerId)      → 触发模型准备（下载/解压）
 *   snapshot()               → { providers: [{ id, downloadSources, preparation: { phase, completedBytes, totalBytes, message } }] }
 *
 * provider 固定 `sensevoice-local`（悬浮球 helper 固定消费该 id），phase 语义：
 *   unprepared / downloading / ready / failed / cancelled
 *
 * 模型落盘 `<userData>/speech-to-text/sensevoice/`，三文件字节为悬浮球语音识别
 * 模块声明的精确期望值（sum=241357257）：
 *   models/sensevoice-onnx/model.int8.onnx  239233841
 *   models/sensevoice-onnx/tokens.txt          315894
 *   models/silero/silero_vad.onnx            1807522
 *
 * 同目录的模型同时供 IDE 语音识别「dsh」引擎（sttEngines dsh 路）与悬浮球 ASR 共用。
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { app } from 'electron';
import { aiLogger } from '../../../../../logger';
import { decodeToPcm, readPcm } from '../../../voice/localSttAudio';

/** sensevoice provider 固定 id（官方 officialAsrFrom hard-code 消费） */
const PROVIDER_ID = 'sensevoice-local';

/** 模型根目录（userData 相对，与官方 dshHomePath 同构） */
const MODEL_ROOT_SEGMENTS = ['speech-to-text', 'sensevoice'];

/** 期望文件清单：相对路径 → 精确字节数（dsh-orb ASR_FILES 同源） */
const ASR_FILES: ReadonlyArray<readonly [string, number]> = [
  ['models/sensevoice-onnx/model.int8.onnx', 239_233_841],
  ['models/sensevoice-onnx/tokens.txt', 315_894],
  ['models/silero/silero_vad.onnx', 1_807_522],
];

/** 文件总字节（present 判定汇总值） */
const ASR_TOTAL_BYTES = ASR_FILES.reduce((sum, [, bytes]) => sum + bytes, 0);

/** 下载源（官方 tarball 含全部三文件且字节精确；hf-mirror 提供 model+tokens 直链） */
const DOWNLOAD_SOURCES = [
  'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17.tar.bz2',
  'https://hf-mirror.com/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/resolve/main/model.int8.onnx',
  'https://hf-mirror.com/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/resolve/main/tokens.txt',
];

/** 准备阶段（官方 preparation.phase 契约值） */
export type DshSpeechPhase = 'unprepared' | 'downloading' | 'ready' | 'failed' | 'cancelled';

/** provider 准备状态 */
interface PreparationState {
  phase: DshSpeechPhase;
  completedBytes: number;
  totalBytes: number;
  message: string;
}

/** 官方 snapshot 契约形状 */
interface DshSpeechSnapshot {
  providers: Array<{
    id: string;
    downloadSources: string[];
    preparation: PreparationState;
  }>;
}

/** 进程级单例状态（跨多服务取用共享） */
const sharedState: {
  preparation: PreparationState;
  job: AbortController | null;
} = {
  preparation: { phase: 'unprepared', completedBytes: 0, totalBytes: ASR_TOTAL_BYTES, message: '' },
  job: null,
};

/** 解析模型根目录（userData 缺席兜底 cwd，与 cordisProfileBridge.resolveDataHome 同构） */
function resolveModelRoot(): string {
  try {
    return path.join(app?.getPath?.('userData') ?? process.cwd(), ...MODEL_ROOT_SEGMENTS);
  } catch {
    return path.join(process.cwd(), ...MODEL_ROOT_SEGMENTS);
  }
}

/** 解析模型根目录（供外部引擎线复用：sttEngines dsh 路、设置页状态展示） */
export function resolveDshSenseVoiceRoot(): string {
  return resolveModelRoot();
}

/** 单文件精确字节判定 */
function fileMatches(filePath: string, bytes: number): boolean {
  try {
    return fs.statSync(filePath).size === bytes;
  } catch {
    return false;
  }
}

/** 全部文件是否就位（present 判定，与 dsh-orb asrPresent 同语义） */
export function isDshAsrModelReady(): boolean {
  const root = resolveModelRoot();
  return ASR_FILES.every(([file, bytes]) => fileMatches(path.join(root, file), bytes));
}

/** 汇总已就位字节（下载续传基线） */
function completedBytesNow(): number {
  const root = resolveModelRoot();
  return ASR_FILES.reduce((sum, [file, bytes]) => {
    return fileMatches(path.join(root, file), bytes) ? sum + bytes : sum;
  }, 0);
}

/** 写一条准备状态（浅拷贝防外部突变） */
function setPhase(phase: DshSpeechPhase, message = ''): void {
  sharedState.preparation = {
    ...sharedState.preparation,
    phase,
    message,
  };
}

/** 官方 snapshot 契约：providers 单条目 */
function buildSnapshot(): DshSpeechSnapshot {
  return {
    providers: [
      {
        id: PROVIDER_ID,
        downloadSources: [...DOWNLOAD_SOURCES],
        preparation: { ...sharedState.preparation },
      },
    ],
  };
}

/**
 * 从 tarball 提取三文件（官方 release 包：models/sensevoice-onnx/* 与 models/silero/*）
 *
 * tar.bz2 用系统 tar 解（Windows 10+ 内置 bsdtar 支持 bz2），解出后按清单拷贝到目标。
 * @param tarballPath tar.bz2 本地路径
 * @param root 目标根目录
 */
async function extractTarball(tarballPath: string, root: string): Promise<void> {
  const tmpDir = path.join(path.dirname(tarballPath), 'sensevoice-extract');
  await fsp.mkdir(tmpDir, { recursive: true });
  await new Promise<void>((resolve, reject) => {
    execFile(
      'tar',
      ['-xjf', tarballPath, '-C', tmpDir, '--strip-components=1'],
      { maxBuffer: 8 * 1024 * 1024, timeout: 10 * 60 * 1000, windowsHide: true },
      (error) => {
        if (error) {
          reject(new Error(`tar 解压失败: ${error.message}`));
          return;
        }
        resolve();
      },
    );
  });
  // 解包后目录含 test_wavs/ 与 models/；按清单从 models/ 拷贝
  for (const [rel] of ASR_FILES) {
    const src = path.join(tmpDir, rel);
    const dest = path.join(root, rel);
    if (!fs.existsSync(src)) {
      throw new Error(`解包缺少 ${rel}`);
    }
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    await fsp.copyFile(src, dest);
  }
  // 解压临时目录清理（失败不阻断）
  await fsp.rm(path.dirname(tarballPath), { recursive: true, force: true }).catch(() => undefined);
}

/**
 * 下载 hf-mirror 直链单文件到目标路径
 *
 * @param url 直链地址
 * @param dest 目标文件绝对路径
 * @param total 期望字节数（完成后校验）
 * @param onProgress 字节级进度回调
 */
async function downloadDirect(
  url: string,
  dest: string,
  total: number,
  onProgress: (received: number) => void,
): Promise<void> {
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok || !response.body) {
    throw new Error(`下载失败 HTTP ${response.status}: ${url}`);
  }
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  const tmpPath = `${dest}.part`;
  const stream = fs.createWriteStream(tmpPath);
  let received = 0;
  const decoder = response.body;
  for await (const chunk of decoder) {
    if (sharedState.job?.signal.aborted) {
      stream.destroy();
      await fsp.rm(tmpPath, { force: true }).catch(() => undefined);
      throw new Error('cancelled');
    }
    const buf = chunk as Buffer;
    received += buf.length;
    onProgress(received);
    if (!stream.write(buf)) {
      await new Promise<void>((resolve) => stream.once('drain', resolve));
    }
  }
  await new Promise<void>((resolve, reject) => {
    stream.end(() => resolve());
    stream.on('error', reject);
  });
  // 字节校验（官方 ASR_FILES 精确值）
  if (total > 0 && fs.statSync(tmpPath).size !== total) {
    await fsp.rm(tmpPath, { force: true }).catch(() => undefined);
    throw new Error(`文件字节不符 期望 ${total} 实得 ${fs.statSync(tmpPath).size}`);
  }
  await fsp.rename(tmpPath, dest);
}

/**
 * 执行模型准备（下载 + 校验 + 落盘）
 *
 * tarball 全量源（官方 1GB 包，含 VAD）；直链 fallback（model+tokens，VAD 缺席时再补 v4 源）。
 */
async function runPreparation(): Promise<void> {
  const root = resolveModelRoot();
  await fsp.mkdir(root, { recursive: true });
  const baseline = completedBytesNow();
  sharedState.preparation = {
    phase: 'downloading',
    completedBytes: baseline,
    totalBytes: ASR_TOTAL_BYTES,
    message: '',
  };

  // 已完整就位：直接 ready
  if (baseline === ASR_TOTAL_BYTES) {
    setPhase('ready');
    return;
  }

  const tmpDir = path.join(root, '.download');
  await fsp.mkdir(tmpDir, { recursive: true });

  // 路线 1：官方 tarball（字节精确含 VAD）
  const tarballPath = path.join(tmpDir, 'sensevoice.tar.bz2');
  try {
    let lastReport = 0;
    await downloadDirect(
      DOWNLOAD_SOURCES[0],
      tarballPath,
      0, // tarball 无固定字节基线（官方 release 可能更新），完成后按清单校验
      (received) => {
        // 进度按已完成字节近似推进（tarball 占大头）
        const now = Date.now();
        if (now - lastReport < 200) return;
        lastReport = now;
        sharedState.preparation = {
          ...sharedState.preparation,
          completedBytes: Math.min(baseline + received, ASR_TOTAL_BYTES),
        };
      },
    );
    await extractTarball(tarballPath, root);
    if (isDshAsrModelReady()) {
      setPhase('ready');
      return;
    }
    throw new Error('tarball 解包后文件清单不完整');
  } catch (error) {
    if (sharedState.job?.signal.aborted) {
      setPhase('cancelled');
      return;
    }
    aiLogger?.warn?.(
      `[dsh-speech] tarball 源失败转直链: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  // 路线 2：hf-mirror 直链（model + tokens；VAD 走 freddyaboulton 镜像）
  try {
    const modelPath = path.join(root, 'models/sensevoice-onnx/model.int8.onnx');
    const tokensPath = path.join(root, 'models/sensevoice-onnx/tokens.txt');
    const vadPath = path.join(root, 'models/silero/silero_vad.onnx');
    await downloadDirect(
      DOWNLOAD_SOURCES[1],
      modelPath,
      ASR_FILES[0][1],
      (received) => {
        sharedState.preparation = {
          ...sharedState.preparation,
          completedBytes: Math.min(baseline + received, ASR_TOTAL_BYTES),
        };
      },
    );
    await downloadDirect(DOWNLOAD_SOURCES[2], tokensPath, ASR_FILES[1][1], () => undefined);
    // VAD 文件字节要求精确（1807522）：近似字节版本会被消费方 sameSize 校验拒绝，
    // 直链源只提供模型与词表，VAD 缺席时必须经 tarball 源补齐
    if (!fileMatches(vadPath, ASR_FILES[2][1])) {
      throw new Error('VAD v4 需经 tarball 源补齐');
    }
    if (isDshAsrModelReady()) {
      setPhase('ready');
      return;
    }
    throw new Error('直链下载后文件清单不完整');
  } catch (error) {
    if (sharedState.job?.signal.aborted) {
      setPhase('cancelled');
      return;
    }
    const message = error instanceof Error ? error.message : String(error);
    aiLogger?.warn?.(`[dsh-speech] 模型准备失败: ${message}`);
    setPhase('failed', message);
    return;
  }
}

/**
 * 官方 speechToText 服务实现（挂载到 cordis ctx 的 `speechToText` 服务键）
 *
 * prepare 幂等：重复调用在 downloading 期间返回当前任务；ready 期直接就位。
 */
export function createDshSpeechService(): {
  prepare: (providerId: string) => void;
  snapshot: () => DshSpeechSnapshot;
} {
  return {
    prepare: (providerId: string) => {
      if (providerId !== PROVIDER_ID) {
        return;
      }
      if (sharedState.job) {
        // 进行中：幂等返回
        return;
      }
      if (isDshAsrModelReady()) {
        setPhase('ready');
        return;
      }
      const controller = new AbortController();
      sharedState.job = controller;
      setPhase('downloading');
      void runPreparation()
        .catch((error) => {
          const message = error instanceof Error ? error.message : String(error);
          aiLogger?.warn?.(`[dsh-speech] prepare 异常: ${message}`);
          setPhase('failed', message);
        })
        .finally(() => {
          sharedState.job = null;
        });
    },
    snapshot: () => buildSnapshot(),
  };
}

/** 下载中取消（悬浮球无该入口；供设置页/诊断用） */
export function cancelDshSpeechPreparation(): void {
  sharedState.job?.abort();
}

// ==== SenseVoice 推理线（IDE 语音识别 dsh 引擎消费面） ====

/** sherpa-onnx-node 模块最小类型面（运行时为官方原生绑定，any 禁令下按 unknown 收窄） */
interface SherpaOfflineRecognizer {
  createStream: () => {
    acceptWaveform: (input: { sampleRate: number; samples: Float32Array }) => void;
  };
  decode: (stream: unknown) => void;
  getResult: (stream: unknown) => { text: string };
}

/** sherpa-onnx-node 模块形状（本实现消费面） */
interface SherpaOnnxNodeModule {
  OfflineRecognizer: new (config: {
    featConfig: { sampleRate: number; featureDim: number };
    modelConfig: {
      senseVoice: { model: string; language: string; useInverseTextNormalization: number };
      tokens: string;
      numThreads: number;
      provider: string;
      debug: number;
    };
  }) => SherpaOfflineRecognizer;
}

/** 进程级识别器缓存（模型文件不变，识别器可跨请求复用；加载失败时置 null 不再重试） */
let cachedRecognizer: SherpaOfflineRecognizer | null | undefined;

/** 识别器互斥（并发请求串行排队，避免 ONNX 会话并发解码竞争） */
let recognizeChain: Promise<unknown> = Promise.resolve();

/**
 * 加载 SenseVoice 识别器（进程级单例）
 *
 * sherpa-onnx-node 为插件同款可选依赖（2.0.4），缺失或加载失败返回 null。
 */
async function loadRecognizer(): Promise<SherpaOfflineRecognizer | null> {
  if (cachedRecognizer !== undefined) {
    return cachedRecognizer;
  }
  if (!isDshAsrModelReady()) {
    return null;
  }
  try {
    const root = resolveModelRoot();
    // info 原生绑定按需加载：宿主未安装 sherpa-onnx-node 时回落 null（不阻断进程）；
    //      createRequire 绕开 TS 模块解析（该依赖不在宿主 package.json）
    const requireNative = createRequire(__filename);
    const sherpa = requireNative('sherpa-onnx-node') as SherpaOnnxNodeModule;
    const recognizer = new sherpa.OfflineRecognizer({
      featConfig: { sampleRate: 16000, featureDim: 80 },
      modelConfig: {
        senseVoice: {
          model: path.join(root, 'models/sensevoice-onnx/model.int8.onnx'),
          language: 'auto',
          useInverseTextNormalization: 1,
        },
        tokens: path.join(root, 'models/sensevoice-onnx/tokens.txt'),
        numThreads: 2,
        provider: 'cpu',
        debug: 0,
      },
    });
    cachedRecognizer = recognizer;
    return recognizer;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    aiLogger?.warn?.(`[dsh-speech] sherpa-onnx 加载失败: ${message}`);
    cachedRecognizer = null;
    return null;
  }
}

/**
 * 用 dsh SenseVoice 模型转写一段音频文件
 *
 * @param audioPath 音频文件路径（任意 ffmpeg 可解码容器，webm/wav/mp3 等）
 * @returns 识别文本
 * @throws 模型未就绪 / sherpa 依赖缺失 / 识别失败
 */
export async function transcribeWithDshStt(audioPath: string): Promise<string> {
  const recognizer = await loadRecognizer();
  if (!recognizer) {
    throw new Error('dsh-stt-unavailable');
  }
  // info 复用本地引擎同款解码线：任意容器 → 16k mono f32le 临时文件 → Float32
  const tempPcm = `${audioPath}.dsh.pcm`;
  try {
    await decodeToPcm(audioPath, tempPcm);
    const samples = await readPcm(tempPcm);
    // info 串行排队：识别器实例非并发安全（官方 worker 单线程消费同款约束）
    const run = async (): Promise<string> => {
      const stream = recognizer.createStream();
      stream.acceptWaveform({ sampleRate: 16000, samples });
      recognizer.decode(stream);
      return recognizer.getResult(stream).text.trim();
    };
    const result = recognizeChain.then(run, run);
    recognizeChain = result.catch(() => undefined);
    return await result;
  } finally {
    await fsp.rm(tempPcm, { force: true }).catch(() => undefined);
  }
}

