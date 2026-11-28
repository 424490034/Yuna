/**
 * xAI 语音转写 runner
 *
 * 口径：
 * - 走 multipart POST /stt，`file` 必须最后追加，避免服务端忽略其后的字段；
 * - 响应词级时间戳归一化为 { word, start, end, speaker? }；
 * - 用量秒数优先取 usage.seconds，缺失时用顶层 duration 兜底。
 */

import path from 'node:path';
import { XAI_STT_MODEL_ID } from './xaiVoiceConfig';
import { XaiVoiceError } from './xaiVoiceErrors';
import {
  mapXaiTranscriptionUsage,
  type VoiceAudioUsage,
} from './xaiVoiceUsage';

/** 归一化后的词级时间戳 */
export interface XaiTranscriptionWord {
  /** 词文本 */
  word: string;
  /** 开始秒 */
  start: number;
  /** 结束秒 */
  end: number;
  /** 说话人（可选） */
  speaker?: number | string;
}

/** 转写请求 */
export interface XaiSttRequest {
  /** 音频字节 */
  audio: Uint8Array;
  /** MIME 类型 */
  mimeType: string;
  /** 上传文件名 */
  fileName?: string;
  /** 语言提示 */
  language?: string;
  /** 提示词（xAI 不支持，传入即拒绝） */
  prompt?: string;
  /** 取消信号 */
  signal?: AbortSignal;
}

/** 转写选项 */
export interface XaiSttOptions {
  /** 归一化服务地址（含 /v1） */
  baseUrl: string;
  /** 访问密钥 */
  apiKey: string;
  /** 模型标识（缺省目录口径） */
  modelId?: string;
  /** fetch 实现（测试注入） */
  fetchImpl?: typeof fetch;
  /** 超时毫秒 */
  timeoutMs?: number;
}

/** 转写结果 */
export interface XaiSttResult {
  /** 转写文本 */
  text: string;
  /** 识别语言 */
  language?: string;
  /** 音频时长（秒） */
  duration?: number;
  /** 词级时间戳 */
  words?: XaiTranscriptionWord[];
  /** 计费秒数 */
  seconds?: number;
  /** 归一化用量 */
  usage: VoiceAudioUsage;
}

/** 缺省请求超时 */
const DEFAULT_TIMEOUT_MS = 120_000;

/** 扩展名到 MIME 的映射 */
const AUDIO_MIME_BY_EXTENSION: Readonly<Record<string, string>> = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.m4b': 'audio/mp4',
  '.webm': 'audio/webm',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/opus',
  '.flac': 'audio/flac',
  '.aac': 'audio/aac',
  '.amr': 'audio/amr',
  '.wma': 'audio/x-ms-wma',
};

/** 判断是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** 读取有限非负数字 */
function readNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : undefined;
}

/**
 * 根据文件名解析 MIME 类型
 *
 * @param fileName 音频文件名或路径
 * @returns MIME 类型（未知回落二进制流）
 */
export function resolveAudioMimeType(fileName: string): string {
  const extension = path.extname(fileName).toLowerCase();
  return AUDIO_MIME_BY_EXTENSION[extension] ?? 'application/octet-stream';
}

/** 构建 multipart 表单（file 最后追加） */
function buildFormData(request: XaiSttRequest, modelId: string): FormData {
  if (request.prompt !== undefined && request.prompt.trim()) {
    throw new XaiVoiceError(
      'unsupported-option',
      'xAI 语音转写不支持提示词参数，请移除 prompt 后重试',
    );
  }
  const form = new FormData();
  form.append('model', modelId);
  if (request.language?.trim()) {
    form.append('language', request.language.trim());
  }
  const bytes = request.audio;
  const buffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
  const fileName = request.fileName?.trim() || 'audio';
  form.append('file', new Blob([buffer], { type: request.mimeType }), fileName);
  return form;
}

/** 解析词级时间戳数组（缺省返回 undefined） */
function parseWords(raw: unknown): XaiTranscriptionWord[] | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (!Array.isArray(raw)) {
    throw new XaiVoiceError('malformed-response', '转写响应的 words 不是数组');
  }
  return raw.map((item, index) => {
    if (!isRecord(item) || typeof item.text !== 'string') {
      throw new XaiVoiceError(
        'malformed-response',
        `转写响应词 ${index} 缺少文本字段`,
      );
    }
    const start = readNumber(item.start);
    const end = readNumber(item.end);
    if (start === undefined || end === undefined) {
      throw new XaiVoiceError(
        'malformed-response',
        `转写响应词 ${index} 时间戳非法`,
      );
    }
    const speaker =
      typeof item.speaker === 'number' || typeof item.speaker === 'string'
        ? item.speaker
        : undefined;
    return {
      word: item.text,
      start,
      end,
      ...(speaker !== undefined ? { speaker } : {}),
    };
  });
}

/** 解析转写响应体 */
function parseResponse(body: unknown): XaiSttResult {
  if (!isRecord(body) || typeof body.text !== 'string') {
    throw new XaiVoiceError('malformed-response', '转写响应缺少 text 字段');
  }
  const language =
    typeof body.language === 'string' ? body.language : undefined;
  const duration = readNumber(body.duration);
  const words = parseWords(body.words);
  const usage = mapXaiTranscriptionUsage(body.usage, duration);
  return {
    text: body.text,
    ...(language !== undefined ? { language } : {}),
    ...(duration !== undefined ? { duration } : {}),
    ...(words !== undefined ? { words } : {}),
    ...(usage.seconds !== undefined ? { seconds: usage.seconds } : {}),
    usage,
  };
}

/**
 * 调用 xAI 语音转写接口
 *
 * @param request 转写请求
 * @param options 服务地址与凭据
 * @returns 转写结果与用量
 */
export async function transcribeXaiVoice(
  request: XaiSttRequest,
  options: XaiSttOptions,
): Promise<XaiSttResult> {
  const form = buildFormData(request, options.modelId ?? XAI_STT_MODEL_ID);
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutSignal = AbortSignal.timeout(
    options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  );
  const signal = request.signal
    ? AbortSignal.any([request.signal, timeoutSignal])
    : timeoutSignal;
  const response = await fetchImpl(`${options.baseUrl.replace(/\/+$/, '')}/stt`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${options.apiKey}`,
      Accept: 'application/json',
    },
    body: form,
    signal,
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new XaiVoiceError(
      'http-error',
      `xAI 语音转写失败（${response.status}）：${detail.slice(0, 300)}`,
      response.status,
    );
  }
  const body: unknown = await response.json();
  return parseResponse(body);
}
