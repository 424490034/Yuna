// src/main/utils/nodeServer/server/channels/qq/onebot/onebotVoiceInbound.ts
// info OneBot 语音入站纯逻辑：识别 record 段、逐条转写、失败降级与临时文件清理（依赖可注入）

import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import axios from 'axios';

import type { OneBotEventFrame } from './onebotProtocol';

// info 语音段结构（file/url 均可选，缺失时由解析层降级处理）
export interface VoiceSegment {
  // info 协议端音频文件名
  file?: string;
  // info 音频直链地址
  url?: string;
}

// info 转写依赖（便于单测注入，不真实调用下载与模型）
export interface VoiceTranscribeDeps {
  // info 把语音段解析为本地音频路径
  resolveAudio: (segment: VoiceSegment) => Promise<string>;
  // info 调用本地 STT 转写音频
  transcribe: (audioPath: string) => Promise<string>;
  // info 用后清理音频路径（缺省走 fs.unlink）
  removeAudio?: (audioPath: string) => Promise<void>;
  // info 单条失败回调（用于适配器脱敏记日志）
  onError?: (error: unknown) => void;
}

// info 开关关闭时的提示文本
export const VOICE_DISABLED_HINT = '[收到语音消息，语音转文字未开启]';

// info 单条转写失败时的降级文本
export const VOICE_FAILED_HINT = '[语音转写失败]';

// info 成功转写文本的统一前缀
export const VOICE_TEXT_PREFIX = '[语音] ';

// info 默认清理实现：文件不存在或删除失败均静默忽略
async function defaultRemoveAudio(audioPath: string): Promise<void> {
  try {
    await fs.promises.unlink(audioPath);
  } catch {
    // info 临时文件已被清理或从未创建
  }
}

// info 判断是否为 http(s) 直链
export function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

// info 语音下载体积上限（20MB）
const VOICE_DOWNLOAD_MAX_BYTES = 20 * 1024 * 1024;

// info 判断 IPv4 是否属于私有/环回/链路本地网段
function isPrivateIpv4(host: string): boolean {
  const parts = host.split('.');
  if (parts.length !== 4) {
    return false;
  }
  const octets = parts.map((part) => Number(part));
  if (octets.some((value) => !Number.isInteger(value) || value < 0 || value > 255)) {
    return false;
  }
  const [a, b] = octets;
  if (a === 127 || a === 10 || a === 0) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 169 && b === 254) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

// info 判断 IPv6 是否属于环回/链路本地/ULA
function isPrivateIpv6(host: string): boolean {
  const normalized = host.toLowerCase();
  if (normalized === '::1' || normalized === '::') return true;
  if (normalized.startsWith('fe8') || normalized.startsWith('fe9')) return true;
  if (normalized.startsWith('fea') || normalized.startsWith('feb')) return true;
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
  // info IPv4 映射地址按内嵌 IPv4 判定
  if (normalized.startsWith('::ffff:')) {
    const rest = normalized.slice('::ffff:'.length);
    if (rest.includes('.')) {
      return isPrivateIpv4(rest);
    }
    const groups = rest.split(':');
    if (groups.length !== 2) {
      return true;
    }
    const high = Number.parseInt(groups[0], 16);
    const low = Number.parseInt(groups[1], 16);
    if (!Number.isInteger(high) || !Number.isInteger(low)) {
      return true;
    }
    const embedded = [
      (high >> 8) & 0xff,
      high & 0xff,
      (low >> 8) & 0xff,
      low & 0xff,
    ].join('.');
    return isPrivateIpv4(embedded);
  }
  return false;
}

// info 校验音频地址：仅 http(s) 且禁止私有/环回/链路本地目标
export function isAllowedAudioUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return false;
  }
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host) {
    return false;
  }
  if (host === 'localhost' || host.endsWith('.localhost')) {
    return false;
  }
  if (isPrivateIpv4(host) || isPrivateIpv6(host)) {
    return false;
  }
  return true;
}

// info 解析音频扩展名：白名单外统一按 wav 落盘
function resolveAudioExtension(source: string): string {
  const allowed = new Set(['.wav', '.amr', '.mp3', '.ogg', '.flac', '.m4a', '.silk']);
  try {
    const ext = path.extname(new URL(source).pathname).toLowerCase();
    return allowed.has(ext) ? ext : '.wav';
  } catch {
    const ext = path.extname(source).toLowerCase();
    return allowed.has(ext) ? ext : '.wav';
  }
}

// info 下载网络音频到临时目录；失败时清理半成品并抛出
export async function downloadAudioToTemp(url: string, tempDir: string): Promise<string> {
  if (!isAllowedAudioUrl(url)) {
    throw new Error('语音音频地址不安全，已拒绝下载');
  }
  const filePath = path.join(tempDir, `onebot-voice-${randomUUID()}${resolveAudioExtension(url)}`);
  await fs.promises.mkdir(tempDir, { recursive: true });
  try {
    const response = await axios.get<ArrayBuffer>(url, {
      responseType: 'arraybuffer',
      timeout: 20_000,
      maxContentLength: VOICE_DOWNLOAD_MAX_BYTES,
      maxBodyLength: VOICE_DOWNLOAD_MAX_BYTES,
      // info 不跟随重定向，避免跳转到内网/跨主机
      maxRedirects: 0,
      validateStatus: (status) => status >= 200 && status < 300,
    });
    await fs.promises.writeFile(filePath, Buffer.from(response.data));
    return filePath;
  } catch (error) {
    await defaultRemoveAudio(filePath);
    throw error;
  }
}

// info 把协议端本地音频复制到临时目录，避免清理时误删协议端文件
export async function copyAudioToTemp(localPath: string, tempDir: string): Promise<string> {
  const filePath = path.join(tempDir, `onebot-voice-${randomUUID()}${resolveAudioExtension(localPath)}`);
  await fs.promises.mkdir(tempDir, { recursive: true });
  try {
    await fs.promises.copyFile(localPath, filePath);
    return filePath;
  } catch (error) {
    await defaultRemoveAudio(filePath);
    throw error;
  }
}

// info 从 get_record 回包提取可用地址（兼容字符串、url、file 三种形态）
export function extractRecordAudioSource(data: unknown): string | undefined {
  if (typeof data === 'string' && data.trim()) {
    return data.trim();
  }
  if (!data || typeof data !== 'object') {
    return undefined;
  }
  const record = data as { url?: unknown; file?: unknown };
  const url = typeof record.url === 'string' ? record.url.trim() : '';
  if (url) {
    return url;
  }
  const file = typeof record.file === 'string' ? record.file.trim() : '';
  return file || undefined;
}

// info 语音音频解析依赖（动作调用与临时目录可注入）
export interface VoiceAudioResolveDeps {
  // info OneBot 动作调用
  sendAction: (action: string, params: Record<string, unknown>) => Promise<unknown>;
  // info 临时音频目录
  tempDir: string;
}

// info 把单条语音解析为本地临时路径：优先 url 直连，否则 get_record 取地址
export async function resolveVoiceAudio(
  segment: VoiceSegment,
  deps: VoiceAudioResolveDeps,
): Promise<string> {
  let source = segment.url;
  if (!source && segment.file) {
    const data = await deps.sendAction('get_record', { file: segment.file, out_format: 'wav' });
    source = extractRecordAudioSource(data);
  }
  if (!source) {
    throw new Error(segment.file ? 'get_record 回包缺少可用地址' : '语音段缺少 file/url');
  }
  if (isHttpUrl(source)) {
    return downloadAudioToTemp(source, deps.tempDir);
  }
  const localPath = source.startsWith('file://') ? source.slice('file://'.length) : source;
  return copyAudioToTemp(localPath, deps.tempDir);
}

// info 从事件帧提取全部 record 段（record 存在即视为语音内容）
export function extractVoiceSegments(frame: OneBotEventFrame): VoiceSegment[] {
  const message = frame.message;
  if (!Array.isArray(message)) {
    return [];
  }
  const segments: VoiceSegment[] = [];
  for (const segment of message) {
    if (segment?.type !== 'record') {
      continue;
    }
    const rawUrl = segment.data?.url;
    const rawFile = segment.data?.file;
    const url = typeof rawUrl === 'string' && rawUrl.trim() ? rawUrl.trim() : undefined;
    const file = typeof rawFile === 'string' && rawFile.trim() ? rawFile.trim() : undefined;
    segments.push({
      ...(file ? { file } : {}),
      ...(url ? { url } : {}),
    });
  }
  return segments;
}

// info 逐条转写语音段：失败只降级为提示文本，不中断其余条目
export async function transcribeVoiceSegments(
  segments: VoiceSegment[],
  deps: VoiceTranscribeDeps,
): Promise<string> {
  const removeAudio = deps.removeAudio ?? defaultRemoveAudio;
  const blocks: string[] = [];
  for (const segment of segments) {
    let audioPath: string | undefined;
    try {
      audioPath = await deps.resolveAudio(segment);
      const text = (await deps.transcribe(audioPath)).trim();
      blocks.push(text ? `${VOICE_TEXT_PREFIX}${text}` : VOICE_FAILED_HINT);
    } catch (error) {
      deps.onError?.(error);
      blocks.push(VOICE_FAILED_HINT);
    } finally {
      if (audioPath) {
        await removeAudio(audioPath);
      }
    }
  }
  return blocks.join('\n');
}

// info 根据开关决定语音文本：无语音段不产出，关闭时给提示，开启时转写
export async function resolveVoiceText(
  segments: VoiceSegment[],
  enabled: boolean,
  deps: VoiceTranscribeDeps,
): Promise<string | undefined> {
  if (segments.length === 0) {
    return undefined;
  }
  if (!enabled) {
    return VOICE_DISABLED_HINT;
  }
  return transcribeVoiceSegments(segments, deps);
}
