/**
 * Edge 在线语音协议实现
 *
 * 协议要点：
 * - WebSocket 连接 Edge 朗读端点，ConnectionId 每次随机；
 * - 先发 speech.config 指定 mp3 输出格式，再发 SSML；
 * - 二进制帧 = 2 字节大端头长度 + 头文本 + 音频体；
 * - 文本帧出现 Path:turn.end 表示合成结束。
 */

import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';
import { EDGE_GEC_VERSION, generateSecMsGec } from './edgeSecMsGec';
import { TtsEngineError, toErrorMessage } from './types';

/** 公开客户端令牌 */
const TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';

/** Edge 朗读服务地址 */
const EDGE_WS_BASE = `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=${TRUSTED_CLIENT_TOKEN}`;

/** 输出音频格式 */
const EDGE_OUTPUT_FORMAT = 'audio-24khz-48kbitrate-mono-mp3';

/** 默认超时时间（毫秒） */
export const EDGE_TTS_TIMEOUT_MS = 20_000;

/** 连接请求头（朗读端点按浏览器扩展场景校验） */
const EDGE_HEADERS = {
  Pragma: 'no-cache',
  'Cache-Control': 'no-cache',
  Origin: 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
  'Accept-Encoding': 'gzip, deflate, br, zstd',
  'Accept-Language': 'en-US,en;q=0.9',
  'Sec-WebSocket-Version': '13',
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0',
};

/** 本机时钟偏差（毫秒）：403 响应携带服务端 Date 时自动校正 */
let clockSkewMs = 0;

/** 星期与月份（用于 Edge 要求的时间戳格式） */
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

/** Edge 时间戳格式 */
function edgeTimestamp(date = new Date()): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return [
    WEEKDAYS[date.getUTCDay()],
    MONTHS[date.getUTCMonth()],
    pad(date.getUTCDate()),
    date.getUTCFullYear(),
    `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`,
    'GMT+0000 (Coordinated Universal Time)',
  ].join(' ');
}

/** XML 文本转义 */
export function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** 从音色名推断 SSML 语言 */
export function resolveEdgeLanguage(voice: string): string {
  const match = /^([a-z]{2}-[A-Z]{2})-/.exec(voice);
  return match ? match[1] : 'zh-CN';
}

/** 语速归一化为 Edge prosody 百分比（-10~10 → -100%~+100%） */
export function toEdgeProsodyRate(rate: number | null | undefined): string | null {
  if (rate === null || rate === undefined || !Number.isFinite(rate) || rate === 0) {
    return null;
  }
  const percent = Math.round(Math.max(-10, Math.min(10, rate)) * 10);
  return `${percent > 0 ? '+' : ''}${percent}%`;
}

/** 构建 SSML 文档（文本已转义；语速非 0 时包裹 prosody） */
export function buildEdgeSsml(text: string, voice: string, rate?: number | null): string {
  const language = resolveEdgeLanguage(voice);
  const prosody = toEdgeProsodyRate(rate);
  const body = escapeXml(text);
  return [
    `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='${language}'>`,
    `<voice name='${escapeXml(voice)}'>`,
    prosody ? `<prosody rate='${prosody}'>${body}</prosody>` : body,
    '</voice>',
    '</speak>',
  ].join('');
}

/** 构建 speech.config 文本帧 */
export function buildEdgeConfigMessage(): string {
  const payload = {
    context: {
      synthesis: {
        audio: {
          metadataoptions: { sentenceBoundaryEnabled: 'false', wordBoundaryEnabled: 'false' },
          outputFormat: EDGE_OUTPUT_FORMAT,
        },
      },
    },
  };
  return [
    `X-Timestamp:${edgeTimestamp()}`,
    'Content-Type:application/json; charset=utf-8',
    'Path:speech.config',
    '',
    '',
    JSON.stringify(payload),
  ].join('\r\n');
}

/** 构建 SSML 文本帧 */
export function buildEdgeSsmlMessage(text: string, voice: string, rate?: number | null): string {
  const requestId = randomUUID().replace(/-/g, '').toUpperCase();
  return [
    `X-RequestId:${requestId}`,
    'Content-Type:application/ssml+xml',
    `X-Timestamp:${edgeTimestamp()}`,
    'Path:ssml',
    '',
    '',
    buildEdgeSsml(text, voice, rate),
  ].join('\r\n');
}

/** 读取帧头文本 */
function readFrameHeader(frame: Buffer): string {
  if (frame.length < 2) {
    return '';
  }
  const headerLength = frame.readUInt16BE(0);
  const end = 2 + headerLength;
  if (end > frame.length) {
    return '';
  }
  return frame.subarray(2, end).toString('utf8');
}

/**
 * 解析二进制音频帧
 * @param frame WebSocket 二进制消息
 * @returns 音频体（非音频帧返回 null）
 */
export function parseEdgeAudioFrame(frame: Buffer): Buffer | null {
  const header = readFrameHeader(frame);
  if (!header.includes('Path:audio')) {
    return null;
  }
  const headerLength = frame.readUInt16BE(0);
  return frame.subarray(2 + headerLength);
}

/** WebSocket 数据归一化为 Buffer */
function toBuffer(data: WebSocket.RawData): Buffer {
  if (Buffer.isBuffer(data)) {
    return data;
  }
  if (Array.isArray(data)) {
    return Buffer.concat(data);
  }
  return Buffer.from(data as ArrayBuffer);
}

/** 合成会话句柄 */
export interface EdgeSynthesisSession {
  /** 当前连接 */
  socket: WebSocket;
  /** 主动中断 */
  abort: (error: Error) => void;
}

/** 合成钩子 */
export interface EdgeSynthesisHooks {
  /** 超时毫秒 */
  timeoutMs: number;
  /** 会话建立回调（用于 stop） */
  onSession?: (session: EdgeSynthesisSession) => void;
  /** 会话结束回调 */
  onSettled?: () => void;
  /** 音频帧到达回调（按到达顺序逐帧下发，用于边合成边转码播放） */
  onAudioChunk?: (chunk: Buffer) => void;
}

/** HTTP 响应错误附加信息（用于 403 时钟校正重试） */
interface EdgeHttpError extends Error {
  /** HTTP 状态码 */
  statusCode?: number;
  /** 服务端 Date 毫秒时间戳 */
  serverDateMs?: number;
}

/**
 * 单次连接 Edge 并合成 mp3 音频
 * @param text 待合成文本
 * @param voice 音色
 * @param hooks 会话钩子
 * @param rate 语速（-10~10；缺省不加 prosody）
 * @returns mp3 音频字节
 */
function runEdgeSession(
  text: string,
  voice: string,
  hooks: EdgeSynthesisHooks,
  rate?: number | null,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let settled = false;
    let timer: NodeJS.Timeout | null = null;
    const socket = new WebSocket(
      `${EDGE_WS_BASE}&Sec-MS-GEC=${generateSecMsGec(Date.now() + clockSkewMs)}&Sec-MS-GEC-Version=${EDGE_GEC_VERSION}` +
        `&ConnectionId=${randomUUID().toUpperCase()}`,
      { headers: EDGE_HEADERS },
    );

    /** 结束会话（只结算一次） */
    const finish = (error: Error | null): void => {
      if (settled) {
        return;
      }
      settled = true;
      if (timer) {
        clearTimeout(timer);
      }
      socket.removeAllListeners();
      try {
        socket.close();
      } catch {
        // info 连接已关闭
      }
      hooks.onSettled?.();
      if (error) {
        reject(error);
      } else if (chunks.length === 0) {
        reject(new TtsEngineError('EDGE_TTS_FAILED', 'Edge 语音未返回音频数据'));
      } else {
        resolve(Buffer.concat(chunks));
      }
    };

    hooks.onSession?.({ socket, abort: (error) => finish(error) });
    timer = setTimeout(
      () => finish(new TtsEngineError('EDGE_TTS_TIMEOUT', 'Edge 语音合成超时')),
      hooks.timeoutMs,
    );

    socket.on('open', () => {
      try {
        socket.send(buildEdgeConfigMessage());
        socket.send(buildEdgeSsmlMessage(text, voice, rate));
      } catch (error) {
        finish(
          new TtsEngineError(
            'EDGE_TTS_FAILED',
            `Edge 语音请求发送失败：${toErrorMessage(error)}`,
            error,
          ),
        );
      }
    });

    socket.on('message', (data, isBinary) => {
      const buffer = toBuffer(data);
      if (isBinary) {
        const audio = parseEdgeAudioFrame(buffer);
        if (audio) {
          chunks.push(audio);
          // info 帧级下发：下游可立即转码/推送，缩短首包时间
          if (hooks.onAudioChunk) {
            try {
              hooks.onAudioChunk(audio);
            } catch (error) {
              finish(
                new TtsEngineError(
                  'EDGE_TTS_FAILED',
                  `Edge 音频帧处理失败：${toErrorMessage(error)}`,
                  error,
                ),
              );
            }
          }
          return;
        }
      }
      if (buffer.toString('utf8').includes('Path:turn.end')) {
        finish(null);
      }
    });

    // info 403 响应携带服务端时间：上层据此校正本机时钟后重试一次
    socket.on('unexpected-response', (_request, response) => {
      const serverDate = response.headers.date;
      const serverDateMs =
        typeof serverDate === 'string' ? Date.parse(serverDate) : Number.NaN;
      // info 消费响应体，避免残留挂起连接
      response.resume();
      const error: EdgeHttpError = new TtsEngineError(
        'EDGE_TTS_FAILED',
        `Edge 语音连接失败：Unexpected server response: ${response.statusCode}`,
      );
      error.statusCode = response.statusCode;
      if (Number.isFinite(serverDateMs)) {
        error.serverDateMs = serverDateMs;
      }
      finish(error);
    });

    socket.on('error', (error) => {
      finish(
        new TtsEngineError(
          'EDGE_TTS_FAILED',
          `Edge 语音连接失败：${toErrorMessage(error)}`,
          error,
        ),
      );
    });

    socket.on('close', () => {
      finish(new TtsEngineError('EDGE_TTS_FAILED', 'Edge 语音连接提前关闭'));
    });
  });
}

/**
 * 连接 Edge 并合成 mp3 音频（403 时按服务端时间校正时钟并重试一次）
 * @param text 待合成文本
 * @param voice 音色
 * @param hooks 会话钩子
 * @param rate 语速（-10~10；缺省不加 prosody）
 * @returns mp3 音频字节
 */
export async function synthesizeEdgeAudio(
  text: string,
  voice: string,
  hooks: EdgeSynthesisHooks,
  rate?: number | null,
): Promise<Buffer> {
  try {
    return await runEdgeSession(text, voice, hooks, rate);
  } catch (error) {
    const httpError = error as EdgeHttpError;
    if (
      httpError.statusCode === 403 &&
      typeof httpError.serverDateMs === 'number'
    ) {
      clockSkewMs = httpError.serverDateMs - Date.now();
      return runEdgeSession(text, voice, hooks, rate);
    }
    throw error;
  }
}

/** 重置时钟偏差（测试用） */
export const resetEdgeClockSkew = (): void => {
  clockSkewMs = 0;
};

export { EDGE_GEC_VERSION, generateSecMsGec } from './edgeSecMsGec';
