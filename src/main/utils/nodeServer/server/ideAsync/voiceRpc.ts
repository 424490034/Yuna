import type { LogicFuncProps } from '../../router';
import { aiLogger } from '../../../logger';
import { systemTtsHost } from '../../../aiRuntime/ide/voice/systemTtsHost';
import type { TtsSpeakOptions } from '../../../aiRuntime/ide/voice/ttsEngines/types';

/** 朗读请求体 */
export interface IdeVoiceSpeakReq {
  /** 待朗读文本 */
  text?: string;
  /** 播放音量（0-100；缺省按引擎默认） */
  volume?: number;
  /** 引擎失败时是否允许系统语音回退（默认 true） */
  allowSystemFallback?: boolean;
  /** 是否等待播放完成并返回失败 */
  awaitCompletion?: boolean;
}

/** 朗读接口响应 */
export interface IdeVoiceRpcResp {
  /** 是否受理成功 */
  ok: boolean;
  /** 失败原因 */
  error?: string;
}

type VoiceProps = LogicFuncProps<IdeVoiceSpeakReq, IdeVoiceRpcResp>;

/** 提取可读错误文案 */
function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 单段朗读最大字符数（受 Windows 环境块上限约束，留足余量） */
const SPEECH_CHUNK_MAX_CHARS = 400;

/**
 * 将长文本切分为可朗读片段（优先按行与句末标点，兜底硬切）
 * @param text 原始文本
 * @returns 片段数组（保持原顺序）
 */
export function splitSpeechChunks(text: string): string[] {
  const chunks: string[] = [];
  /** 追加非空片段 */
  const push = (piece: string): void => {
    const value = piece.trim();
    if (value) {
      chunks.push(value);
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
  /** 音量（非法值忽略；0-100 夹取） */
  const volume =
    typeof body.volume === 'number' && Number.isFinite(body.volume)
      ? Math.max(0, Math.min(100, Math.round(body.volume)))
      : undefined;
  /** 是否允许系统语音回退（缺省允许） */
  const allowSystemFallback = body.allowSystemFallback !== false;
  /** 是否等待播放完成（缺省不等待） */
  const awaitCompletion = body.awaitCompletion === true;
  /** 仅透传显式参数，保持旧调用行为不变 */
  const options: TtsSpeakOptions = {
    ...(volume !== undefined ? { volume } : {}),
    ...(allowSystemFallback === false ? { allowSystemFallback: false } : {}),
    ...(awaitCompletion ? { awaitCompletion: true } : {}),
  };
  /** 是否携带可选参数 */
  const hasOptions = Object.keys(options).length > 0;
  /** 单段朗读（按是否携带参数选择调用形态） */
  const speakChunk = (chunk: string): Promise<void> =>
    hasOptions
      ? systemTtsHost.speak(chunk, 0, options)
      : systemTtsHost.speak(chunk, 0);
  try {
    const chunks = splitSpeechChunks(text);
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

/** 停止当前朗读并清空队列 */
export async function ideVoiceStop(): Promise<IdeVoiceRpcResp> {
  try {
    systemTtsHost.stop();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: toErrorMessage(error) };
  }
}
