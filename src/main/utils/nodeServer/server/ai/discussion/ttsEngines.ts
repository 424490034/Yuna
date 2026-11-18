// info 语音讨论 TTS 引擎适配层：按生效配置路由合成引擎，产出可广播的音频 Buffer
// info online 走 OpenAI 兼容 /audio/speech；system/local 本任务刻意范围收敛不实现（Task 15 验收兜底）
import type { DiscussionTtsSettings } from '../../../../../../shared/ide/discussionVoiceSettings';

/** TTS 合成结果 */
export interface TtsSynthesisResult {
  /** 音频字节（mp3/wav 原始 bytes） */
  audio: Buffer;
  /** MIME 类型（audio/mp3 | audio/wav） */
  mime: string;
}

/** 在线合成请求超时（毫秒） */
const ONLINE_TIMEOUT_MS = 20_000;

/** 合成单句音频（按生效配置路由引擎） */
export async function synthesizeSentence(text: string, tts: DiscussionTtsSettings): Promise<TtsSynthesisResult> {
  // info 在线模式：POST OpenAI 兼容 /audio/speech 端点
  if (tts.mode === 'online') {
    return synthesizeOnline(text, tts);
  }
  // info system/local 面向扬声器播放而非产出 Buffer，架构不同，本任务刻意不实现
  throw new Error('tts-mode-not-supported-yet');
}

/** 在线模式合成：请求形态与错误语义按 OpenAI 兼容约定 */
async function synthesizeOnline(text: string, tts: DiscussionTtsSettings): Promise<TtsSynthesisResult> {
  // info baseUrl 必填：空串直接抛错（配置未填在线服务地址）
  if (!tts.baseUrl) {
    throw new Error('tts-base-url-missing');
  }
  const res = await fetch(`${tts.baseUrl}/audio/speech`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tts.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: tts.model,
      voice: tts.voice,
      speed: tts.speed,
      input: text,
      response_format: 'mp3',
    }),
    signal: AbortSignal.timeout(ONLINE_TIMEOUT_MS),
  });
  // info 非 200 视为合成失败（含 status 便于上层诊断）
  if (!res.ok) {
    throw new Error(`tts-http-${res.status}`);
  }
  // info 200：响应体为音频原始字节（mp3）
  const audio = Buffer.from(await res.arrayBuffer());
  return { audio, mime: 'audio/mp3' };
}
