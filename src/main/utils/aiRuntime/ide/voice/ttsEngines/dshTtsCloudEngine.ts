/**
 * dsh 云端 TTS 引擎：官方 dsh-text-to-speech-deepseek 支撑同口径实现
 *
 * 口径（官方 text-to-speech-deepseek 支撑包实现）：
 * - 端点：凭据部署 origin + `/v1/tools/tts`，POST {text, voice_id, format:'pcm', filter_markdown:false}；
 * - 响应：成功为原始 PCM（16bit 小端、24kHz 单声道）；401 凭据拒绝（换下一凭据重试）；
 * - 凭据：经 cordis `deepseekAuth.candidates({consumer, accepts, billing, destination})`
 *   逐候选认证（account 优先、api-key 兜底），复用既有 dsh 凭据链，无新增凭据入口；
 * - 失败语义：全凭据不可用/请求失败抛 LOCAL_TTS_FAILED，由调度层回退系统语音。
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import {
  TtsEngineError,
  toErrorMessage,
  type TtsEngine,
  type TtsSpeakContext,
} from './types';
import { encodeWav } from './ttsWav';
import { applyWavRate, rateToTempo } from './ttsRate';
import { playWavFile, stopWavPlayback } from './playAudio';
import { getRootCtx } from '../../plugins/cordis/cordisRuntime';

/** 官方 TTS API 路径（text-to-speech-deepseek 的 TTS_PATH） */
const TTS_PATH = '/v1/tools/tts';

/** 消费方标识（官方语义：请求方插件名，用于凭据诊断前缀） */
const CONSUMER = 'ide-voice-tts';

/** 凭据接受面（官方 ORDER：account 优先、api-key 兜底） */
const ACCEPTS = ['account', 'api-key'] as const;

/** 官方 TTS PCM 采样率（24kHz 单声道 16bit 小端） */
const TTS_PCM_SAMPLE_RATE = 24000;

/** 官方 voice_id 集：stella 女声默认、tide 男声 */
const TTS_VOICES = ['stella', 'tide'] as const;

/** 官方默认音色（VOICES 首位即默认，官方语义 stella 女声） */
const DEFAULT_TTS_VOICE: (typeof TTS_VOICES)[number] = TTS_VOICES[0];

/** 官方单请求字符上限（1 万计费单位、中文按 2 计） */
const MAX_CHARACTERS = 5000;

/** 引擎级生成序号（stop 递增，旧合成结果按序号丢弃） */
let generation = 0;

/** 云端候选解析上下文形状（cordis ctx 的最小消费面） */
interface DeepSeekAuthCandidatesCtx {
  /** deepseekAuth 服务（candidates 契约面） */
  deepseekAuth?: {
    /** 官方 candidates：按 accepts/destination 出具认证候选 */
    candidates: (input: {
      consumer: string;
      accepts: readonly string[];
      billing?: string;
      destination: { path: string };
    }) => Promise<
      ReadonlyArray<{
        /** 凭据种类 */
        kind: string;
        /** 绝对端点 */
        endpoint: string;
        /** 就绪请求头 */
        headers: Readonly<Record<string, string>>;
        /** 401 后失效该凭据 */
        reject?: () => Promise<void>;
      }>
    >;
  };
}

/** 从 cordis 根 ctx 解析 deepseekAuth 服务（运行时缺席返回 null） */
function resolveAuthCtx(): DeepSeekAuthCandidatesCtx | null {
  try {
    const ctx = getRootCtx() as unknown as DeepSeekAuthCandidatesCtx | undefined;
    if (!ctx?.deepseekAuth) {
      return null;
    }
    return ctx;
  } catch {
    return null;
  }
}

/** 抖动退避（401 换候选间隙） */
function backoffDelay(attempt: number): number {
  return Math.min(500 * 2 ** attempt, 2000);
}

/**
 * 拉取一段文本的 PCM 合成（逐凭据候选尝试）
 *
 * @param text 待合成文本
 * @param signal 中断信号（generation 变化即中断）
 * @returns 原始 PCM 字节（16bit LE 24kHz mono）
 */
async function synthesizePcm(text: string, signal: AbortSignal): Promise<Buffer> {
  const ctx = resolveAuthCtx();
  const auth = ctx?.deepseekAuth;
  if (!auth) {
    throw new TtsEngineError(
      'LOCAL_TTS_FAILED',
      'dsh 云端语音不可用（凭据服务未就绪）',
    );
  }
  const candidates = await auth.candidates({
    consumer: CONSUMER,
    accepts: ACCEPTS,
    destination: { path: TTS_PATH },
  });
  if (candidates.length === 0) {
    throw new TtsEngineError(
      'LOCAL_TTS_FAILED',
      'dsh 云端语音不可用（无可用凭据，请在设置中登录或配置 API Key）',
    );
  }
  let lastError: unknown;
  for (const [index, candidate] of candidates.entries()) {
    if (signal.aborted) {
      throw new TtsEngineError('TTS_ABORTED', '朗读已中断');
    }
    try {
      const response = await fetch(candidate.endpoint, {
        method: 'POST',
        redirect: 'error',
        signal,
        headers: { ...candidate.headers, 'content-type': 'application/json' },
        body: JSON.stringify({
          text,
          voice_id: DEFAULT_TTS_VOICE,
          format: 'pcm',
          filter_markdown: false,
        }),
      });
      if (response.status === 401) {
        await response.body?.cancel().catch(() => undefined);
        // info 官方语义：401 失效该凭据（reject 结算），换下一候选
        await candidate.reject?.().catch(() => undefined);
        lastError = new Error('HTTP 401');
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        lastError = new Error(`HTTP ${response.status}`);
        continue;
      }
      const described =
        response.headers.get('content-type')?.startsWith('application/json') === true;
      if (described) {
        // info JSON 响应 = 分类失败（官方 failure 契约）
        const payload = (await response.json().catch(() => null)) as
          | { error?: { message?: string } }
          | null;
        lastError = new Error(payload?.error?.message ?? `HTTP ${response.status}`);
        continue;
      }
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length === 0) {
        lastError = new Error('空音频响应');
        continue;
      }
      return buffer;
    } catch (error) {
      if (signal.aborted) {
        throw new TtsEngineError('TTS_ABORTED', '朗读已中断');
      }
      lastError = error;
    }
    // info 候选间隙抖动退避（除最后一个）
    if (index < candidates.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, backoffDelay(index)));
    }
  }
  throw new TtsEngineError(
    'LOCAL_TTS_FAILED',
    `dsh 云端语音合成失败：${lastError instanceof Error ? lastError.message : String(lastError)}`,
    lastError,
  );
}

/** 生成序号推进（stop 语义：旧合成按序号丢弃） */
function advanceGeneration(): void {
  generation += 1;
}

/**
 * 创建 dsh 云端 TTS 引擎（官方 text-to-speech-deepseek 支撑同口径）
 *
 * @returns TtsEngine（speak/stop；prepare/discardPrepared 未实现由调度层跳过）
 */
export function createDshTtsCloudEngine(): TtsEngine {
  return {
    /** 合成并播放一段文本 */
    async speak(context: TtsSpeakContext): Promise<void> {
      const text = context.text.trim();
      if (!text) {
        return;
      }
      // info 官方相同单请求上限：中文按 2 计费单位，超限截断（官方语义 maxCharacters）
      if (text.length > MAX_CHARACTERS) {
        throw new TtsEngineError(
          'LOCAL_TTS_FAILED',
          `朗读文本超长（上限 ${MAX_CHARACTERS} 字符）`,
        );
      }
      const current = generation + 1;
      generation = current;
      const { profile } = context;
      const controller = new AbortController();
      const baseName = `dsh-tts-cloud-${randomUUID()}`;
      const rawPath = path.join(os.tmpdir(), `${baseName}-raw.wav`);
      const filePath = path.join(os.tmpdir(), `${baseName}.wav`);
      try {
        const tempo = rateToTempo(profile.rate);
        // info 合成（24kHz PCM 直返）与序号校验
        const pcm = await synthesizePcm(text, controller.signal);
        if (current !== generation) {
          throw new TtsEngineError('TTS_ABORTED', '朗读已中断');
        }
        const samples = new Float32Array(pcm.length / 2);
        for (let i = 0; i < samples.length; i++) {
          samples[i] = pcm.readInt16LE(i * 2) / 32768;
        }
        await fs.promises.writeFile(rawPath, encodeWav(samples, TTS_PCM_SAMPLE_RATE));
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
        if (controller.signal.aborted) {
          throw new TtsEngineError('TTS_ABORTED', '朗读已中断');
        }
        throw new TtsEngineError(
          'LOCAL_TTS_FAILED',
          `dsh 云端语音合成失败：${toErrorMessage(error)}`,
          error,
        );
      } finally {
        controller.abort();
        for (const file of [rawPath, filePath]) {
          await fsp.rm(file, { force: true }).catch(() => undefined);
        }
      }
    },
    /** 中断当前播放与合成 */
    stop(): void {
      advanceGeneration();
      stopWavPlayback();
    },
  };
}
