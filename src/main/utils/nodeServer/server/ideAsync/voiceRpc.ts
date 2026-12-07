import { randomUUID } from 'node:crypto';
import type { LogicFuncProps } from '../../router';
import { aiLogger } from '../../../logger';
import { setSystemOutputGain, systemTtsHost } from '../../../aiRuntime/ide/voice/systemTtsHost';
import { streamingVocalizer } from '../../../aiRuntime/ide/voice/streamingVocalizer';
import { resolveTtsDuckGain } from '../../../aiRuntime/ide/voice/voiceSettingsCore';
import {
  setPcmStreamGain,
  stopPcmStream,
} from '../../../aiRuntime/ide/voice/pcmStreamHub';
import { cancelStreamingReadAloud } from '../../../aiRuntime/ide/voice/streamingReadAloudBridge';
import { resolveTtsCachePolicy } from '../../../aiRuntime/ide/voice/ttsCachePolicy';
import {
  clearTtsCache,
  getTtsCacheUsage,
  resolveTtsCacheDir,
} from '../../../aiRuntime/ide/voice/ttsEngines/ttsCache';
import type { TtsSpeakOptions } from '../../../aiRuntime/ide/voice/ttsEngines/types';
import { isTtsEntryId, type TtsEntryId } from '../../../../../shared/ide/voiceTtsSettings';
import { rewriteSpeechForReadAloud } from '../../../aiRuntime/ide/voice/speechRewriteRunner';

/** 朗读请求体 */
export interface IdeVoiceSpeakReq {
  /** 待朗读文本 */
  text?: string;
  /** 调用入口（决定使用哪份定制化配置；缺省 readAloud） */
  entry?: TtsEntryId;
  /** 是否等待播放完成并返回失败 */
  awaitCompletion?: boolean;
}

/** 流式朗读开始请求体 */
export interface IdeVoiceStreamStartReq {
  /** 调用入口（缺省 readAloud） */
  entry?: TtsEntryId;
}

/** 流式朗读增量请求体 */
export interface IdeVoiceStreamPushReq {
  /** 增量文本 */
  text?: string;
}

/** 流式朗读结束请求体 */
export interface IdeVoiceStreamEndReq {
  /** 是否等待全部片段播完 */
  awaitCompletion?: boolean;
}

/** 避让请求体 */
export interface IdeVoiceDuckReq {
  /** 目标增益（0-1；缺省读设置中的避让音量） */
  gain?: number;
}

/** 朗读接口响应 */
export interface IdeVoiceRpcResp {
  /** 是否受理成功 */
  ok: boolean;
  /** 失败原因 */
  error?: string;
  /** 是否有活动播放进程实际应用了增益 */
  applied?: boolean;
}

type VoiceProps = LogicFuncProps<IdeVoiceSpeakReq, IdeVoiceRpcResp>;

/** 提取可读错误文案 */
function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 单段朗读最大字符数（受 Windows 环境块上限约束，留足余量） */
const SPEECH_CHUNK_MAX_CHARS = 400;

/** 单段朗读最短字符数（短于此值的相邻片段合并，避免逐行碎片化朗读） */
const SPEECH_CHUNK_MIN_CHARS = 24;

/**
 * 将长文本切分为可朗读片段（优先按行与句末标点，短行合并，兜底硬切）
 * @param text 原始文本
 * @returns 片段数组（保持原顺序）
 */
export function splitSpeechChunks(text: string): string[] {
  const raw: string[] = [];
  /** 追加非空片段 */
  const push = (piece: string): void => {
    const value = piece.trim();
    if (value) {
      raw.push(value);
    }
  };
  for (const line of text.split(/\r?\n/)) {
    if (line.length <= SPEECH_CHUNK_MAX_CHARS) {
      push(line);
      continue;
    }
    // info 超长行按句末标点切分，找不到合适标点则硬切
    let rest = line;
    while (rest.length > SPEECH_CHUNK_MAX_CHARS) {
      const window = rest.slice(0, SPEECH_CHUNK_MAX_CHARS);
      const cut = Math.max(
        window.lastIndexOf('。'),
        window.lastIndexOf('！'),
        window.lastIndexOf('？'),
        window.lastIndexOf('.'),
        window.lastIndexOf('!'),
        window.lastIndexOf('?'),
      );
      const size = cut >= SPEECH_CHUNK_MAX_CHARS / 2 ? cut + 1 : SPEECH_CHUNK_MAX_CHARS;
      push(rest.slice(0, size));
      rest = rest.slice(size);
    }
    push(rest);
  }
  // info 短片段向后合并：Markdown 列表/标题等短行原样入队会被逐段合成播放，
  // info 每段都要独立一次合成往返，听感上只剩开头一两个字；合并到最短长度后再产出
  const chunks: string[] = [];
  let merged = '';
  for (const piece of raw) {
    merged = merged ? `${merged} ${piece}` : piece;
    if (merged.length >= SPEECH_CHUNK_MIN_CHARS) {
      chunks.push(merged);
      merged = '';
    }
  }
  if (merged) {
    chunks.push(merged);
  }
  return chunks;
}

/**
 * 朗读指定文本
 *
 * 只负责入队，不等待播放完成，避免长文本把 HTTP 请求挂住；
 * 播放失败由朗读宿主的上报钩子记录。
 */
export default async function ideVoiceSpeak(props: VoiceProps): Promise<IdeVoiceRpcResp> {
  const body = (props?.requestBody?.body ?? {}) as Record<string, unknown>;
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!text) {
    return { ok: false, error: 'empty-text' };
  }
  /** 调用入口（非法值回落缺省朗读入口） */
  const entry: TtsEntryId = isTtsEntryId(body.entry) ? body.entry : 'readAloud';
  /** 是否等待播放完成（缺省不等待） */
  const awaitCompletion = body.awaitCompletion === true;
  /** 单次朗读的会话标识（新朗读会丢弃旧朗读尚未播放的片段） */
  const sessionId = randomUUID();
  /** 仅透传传输参数；语音参数统一由入口 profile 解析 */
  const options: TtsSpeakOptions = {
    entry,
    ...(awaitCompletion ? { awaitCompletion: true } : {}),
    sessionId,
  };
  /** 单段朗读（入口与等待语义随调用透传） */
  const speakChunk = (chunk: string): Promise<void> =>
    systemTtsHost.speak(chunk, 0, options);
  // info 手动朗读抢占：先取消流式自动朗读与旧 PCM 队列，避免两路语音叠加
  cancelStreamingReadAloud();
  stopPcmStream();
  try {
    // info 默认朗读入口先做口语化改写（失败回退原文本）；pet/onebot 等短播报不改写
    const spoken =
      entry === 'readAloud'
        ? (await rewriteSpeechForReadAloud({ text })) ?? text
        : text;
    const chunks = splitSpeechChunks(spoken);
    if (awaitCompletion) {
      // info 等待模式逐段执行；任一分片失败即停止后续入队并把错误交给调用方
      for (const chunk of chunks) {
        await speakChunk(chunk);
      }
      return { ok: true };
    }
    // info 分片入队：队列串行播放，规避单次环境变量超限（长回复）
    for (const chunk of chunks) {
      void speakChunk(chunk).catch((error: unknown) => {
        aiLogger.warn('[ide-voice] 朗读入队后播放失败:', error);
      });
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, error: toErrorMessage(error) };
  }
}

/** 开始一次流式朗读：清空旧流与既有播放后打开新切分器 */
export async function ideVoiceStreamStart(
  props: LogicFuncProps<IdeVoiceStreamStartReq, IdeVoiceRpcResp>,
): Promise<IdeVoiceRpcResp> {
  const body = props?.requestBody?.body ?? {};
  const entry = isTtsEntryId(body.entry) ? body.entry : undefined;
  stopPcmStream();
  streamingVocalizer.begin(entry ? { entry } : {});
  return { ok: true };
}

/** 流入一段增量文本：首段就绪即开始播放，不等全文合成 */
export async function ideVoiceStreamPush(
  props: LogicFuncProps<IdeVoiceStreamPushReq, IdeVoiceRpcResp>,
): Promise<IdeVoiceRpcResp> {
  const body = props?.requestBody?.body ?? {};
  const text = typeof body.text === 'string' ? body.text : '';
  if (!text) {
    return { ok: false, error: 'empty-text' };
  }
  streamingVocalizer.push(text);
  return { ok: true };
}

/** 结束流式朗读：可选等待全部片段播完 */
export async function ideVoiceStreamEnd(
  props: LogicFuncProps<IdeVoiceStreamEndReq, IdeVoiceRpcResp>,
): Promise<IdeVoiceRpcResp> {
  const body = props?.requestBody?.body ?? {};
  const done = streamingVocalizer.flush();
  if (body.awaitCompletion === true) {
    await done;
  }
  return { ok: true };
}

/** 避让当前朗读：降低播放增益，不打断当前段 */
export async function ideVoiceDuck(
  props: LogicFuncProps<IdeVoiceDuckReq, IdeVoiceRpcResp>,
): Promise<IdeVoiceRpcResp> {
  const body = props?.requestBody?.body ?? {};
  const gain = typeof body.gain === 'number' && Number.isFinite(body.gain)
    ? body.gain
    : resolveTtsDuckGain();
  try {
    // info 连续 PCM 链路在渲染层调整 GainNode；流式/系统链路仍调整播放队列或进程
    const pcmApplied = setPcmStreamGain(gain);
    if (streamingVocalizer.isSpeaking()) {
      streamingVocalizer.duck(gain);
      return { ok: true, applied: true };
    }
    const applied = await setSystemOutputGain(gain);
    return { ok: true, applied: applied || pcmApplied };
  } catch (error) {
    return { ok: false, error: toErrorMessage(error) };
  }
}

/** 恢复当前朗读增益 */
export async function ideVoiceUnduck(): Promise<IdeVoiceRpcResp> {
  try {
    const pcmApplied = setPcmStreamGain(1);
    if (streamingVocalizer.isSpeaking()) {
      streamingVocalizer.unduck();
      return { ok: true, applied: true };
    }
    const applied = await setSystemOutputGain(1);
    return { ok: true, applied: applied || pcmApplied };
  } catch (error) {
    return { ok: false, error: toErrorMessage(error) };
  }
}

/** 停止当前朗读并清空队列（含流式朗读） */
export async function ideVoiceStop(): Promise<IdeVoiceRpcResp> {
  try {
    // info 停止同时结束自动朗读会话，后续增量不再续播
    cancelStreamingReadAloud();
    // info 普通（非流式）朗读队列同样停止，保证停止按钮对两条链路都生效
    systemTtsHost.stop();
    // info 连续 PCM 流清空渲染层队列
    stopPcmStream();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: toErrorMessage(error) };
  }
}

/** 缓存状态响应体 */
export interface IdeVoiceCacheStatsResp {
  /** 查询/清理是否成功 */
  ok: boolean;
  /** 缓存开关是否启用（与实际是否写入一致） */
  enabled: boolean;
  /** 当前占用字节数 */
  usedBytes: number;
  /** 容量上限字节数 */
  limitBytes: number;
  /** 缓存文件数 */
  fileCount: number;
  /** 失败原因 */
  error?: string;
}

/**
 * 查询语音合成缓存占用
 * @returns 缓存状态
 */
export async function ideVoiceCacheStats(): Promise<IdeVoiceCacheStatsResp> {
  try {
    const policy = resolveTtsCachePolicy();
    const usage = await getTtsCacheUsage(resolveTtsCacheDir());
    return {
      ok: true,
      enabled: policy.enabled,
      usedBytes: usage.bytes,
      limitBytes: policy.limitBytes,
      fileCount: usage.files,
    };
  } catch (error) {
    return {
      ok: false,
      enabled: false,
      usedBytes: 0,
      limitBytes: 0,
      fileCount: 0,
      error: toErrorMessage(error),
    };
  }
}

/**
 * 清理语音合成缓存
 * @returns 清理后的缓存状态
 */
export async function ideVoiceCacheClear(): Promise<IdeVoiceCacheStatsResp> {
  try {
    await clearTtsCache(resolveTtsCacheDir());
    return ideVoiceCacheStats();
  } catch (error) {
    return {
      ok: false,
      enabled: false,
      usedBytes: 0,
      limitBytes: 0,
      fileCount: 0,
      error: toErrorMessage(error),
    };
  }
}
