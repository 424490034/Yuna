// info 语音讨论测试连接端点（/ai/discussion/voiceTest，POST）：用设置页未保存的表单值直接测在线引擎连通性
// info 失败不抛错（ok:false + error），设置页展示友好错误；超时 15s
import type { DiscussionSttProtocol, DiscussionSttSettings, DiscussionTtsSettings } from '../../../../../../shared/ide/discussionVoiceSettings';
import type { LogicFuncProps } from '../../../router';
import { transcribeSegment } from './sttEngines';
import { synthesizeSentence } from './ttsEngines';
import { loadDiscussionVoiceSettings } from './discussionVoiceLoader';

/** 测试连接请求（表单未保存值；缺省字段回落已存配置） */
export interface DiscussionVoiceTestRequest {
  /** 测试种类 */
  kind: 'stt' | 'tts';
  /** 在线协议（stt） */
  protocol?: string;
  /** 服务地址 */
  baseUrl?: string;
  /** API Key */
  apiKey?: string;
  /** 模型名 */
  model?: string;
  /** 识别语言（stt） */
  language?: string;
  /** 音色（tts） */
  voice?: string;
  /** 语速（tts） */
  speed?: number;
}

/** 测试连接响应（stt 回 text，tts 回 audioBase64+mime；字段名与设置页 VoiceTestResponse 契约一致） */
export interface DiscussionVoiceTestResponse {
  /** 是否成功 */
  ok: boolean;
  /** stt 转写文本 */
  text?: string;
  /** tts 音频 base64 */
  audioBase64?: string;
  /** tts 音频 MIME */
  mime?: string;
  /** 失败原因 */
  error?: string;
}

// info 测试连接请求 props（nodeServer POST handler 标准形状）
type DiscussionVoiceTestProps = LogicFuncProps<DiscussionVoiceTestResponse, DiscussionVoiceTestRequest>;

/** 测试请求超时（毫秒） */
const VOICE_TEST_TIMEOUT_MS = 15_000;

/** 测试音频规格：1 秒 16k 单声道 16bit PCM 正弦波（440Hz） */
const TEST_SAMPLE_RATE = 16_000;
const TEST_DURATION_SEC = 1;
const TEST_FREQ_HZ = 440;

/** 归一化 stt 在线协议：非法值回落 openai */
function normalizeProtocol(raw: string | undefined, fallback: DiscussionSttProtocol): DiscussionSttProtocol {
  return raw === 'funasr' || raw === 'openai' ? raw : fallback;
}

/**
 * 构造 1 秒 16k 正弦 PCM WAV（内存 Buffer：44 字节标准头 + PCM16 数据）
 */
export function buildTestWav(): Buffer {
  const samples = TEST_SAMPLE_RATE * TEST_DURATION_SEC;
  const dataBytes = samples * 2;
  const wav = Buffer.alloc(44 + dataBytes);
  // info RIFF/WAVE 头（文件大小字段含后续全部字节）
  wav.write('RIFF', 0, 'ascii');
  wav.writeUInt32LE(36 + dataBytes, 4);
  wav.write('WAVE', 8, 'ascii');
  wav.write('fmt ', 12, 'ascii');
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(TEST_SAMPLE_RATE, 24);
  wav.writeUInt32LE(TEST_SAMPLE_RATE * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36, 'ascii');
  wav.writeUInt32LE(dataBytes, 40);
  // info PCM16 正弦采样（440Hz，幅值取 3276≈10% 满幅防削波）
  for (let i = 0; i < samples; i += 1) {
    const v = Math.round(3276 * Math.sin((2 * Math.PI * TEST_FREQ_HZ * i) / TEST_SAMPLE_RATE));
    wav.writeInt16LE(v, 44 + i * 2);
  }
  return wav;
}

/** 带超时执行：超时抛错（引擎函数不透传 AbortSignal，用 Promise.race 兜底） */
function withTimeout<T>(promise: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('voice-test-timeout')), VOICE_TEST_TIMEOUT_MS);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) {
      clearTimeout(timer);
    }
  });
}

// info 测试连接 handler：stt 构造测试音频走在线转写 / tts 直接合成测试句；失败转 ok:false 不抛错
async function discussionVoiceTestHandler(
  requestData: DiscussionVoiceTestProps,
): Promise<DiscussionVoiceTestResponse> {
  const { kind, protocol, baseUrl, apiKey, model, language, voice, speed } = requestData.requestBody.body;
  const saved = loadDiscussionVoiceSettings();

  try {
    // info stt：强制 online（测的就是在线配置；本地引擎测试无意义）
    if (kind === 'stt') {
      const stt: DiscussionSttSettings = {
        mode: 'online',
        protocol: normalizeProtocol(protocol, saved.stt.protocol),
        baseUrl: baseUrl ?? saved.stt.baseUrl,
        apiKey: apiKey ?? saved.stt.apiKey,
        model: model ?? saved.stt.model,
        language: language ?? saved.stt.language,
      };
      const wav = buildTestWav();
      const result = await withTimeout(
        transcribeSegment({ audioBase64: wav.toString('base64'), stt, audioBuffer: wav }),
      );
      return { ok: true, text: result.text };
    }

    // info tts：直接按表单值合成测试句
    if (kind === 'tts') {
      const tts: DiscussionTtsSettings = {
        mode: 'online',
        baseUrl: baseUrl ?? saved.tts.baseUrl,
        apiKey: apiKey ?? saved.tts.apiKey,
        model: model ?? saved.tts.model,
        voice: voice ?? saved.tts.voice,
        speed: typeof speed === 'number' ? speed : saved.tts.speed,
      };
      const result = await withTimeout(synthesizeSentence('语音讨论测试', tts));
      return { ok: true, audioBase64: result.audio.toString('base64'), mime: result.mime };
    }

    throw new Error(`未知测试种类: ${String(kind)}`);
  } catch (err) {
    // info 失败不抛错：设置页展示友好错误
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export default discussionVoiceTestHandler;
