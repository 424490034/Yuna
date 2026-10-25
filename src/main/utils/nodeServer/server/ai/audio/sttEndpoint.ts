/**
 * STT 端点检测会话（逐帧能量 → 语音段边界）
 *
 * 渲染层录音时按固定帧时长推送能量值，主进程复用端点检测内核判断：
 * - speech-start：进入语音段（可用于 UI 反馈）；
 * - speech-end：静音达到阈值，一句话结束（渲染层据此自动停止录音）；
 * - 过短语音不产出 speech-end，渲染层视为噪声丢弃。
 */

import type { LogicFuncProps } from '../../../router';
import {
  createSttEndpointDetector,
  type SttEndpointDetector,
  type SttEndpointEvent,
  type SttEndpointOptions,
} from '../../../../aiRuntime/ide/voice/sttRuntimeCore';

/** 会话空闲回收阈值（毫秒） */
const SESSION_IDLE_TTL_MS = 5 * 60 * 1000;

/** 单会话状态 */
interface EndpointSession {
  /** 端点检测器 */
  detector: SttEndpointDetector;
  /** 最近访问时间 */
  touchedAt: number;
}

/** 会话表（按渲染层会话 id） */
const sessions = new Map<string, EndpointSession>();

/** 请求动作 */
export type SttEndpointAction = 'start' | 'push' | 'finish' | 'cancel';

/** 请求体 */
export interface SttEndpointRequest {
  /** 动作 */
  action: SttEndpointAction;
  /** 会话 id */
  sessionId: string;
  /** push 时的逐帧能量（0~1） */
  energies?: number[];
  /** start 时的检测配置 */
  options?: SttEndpointOptions;
}

/** 响应体 */
export interface SttEndpointResponse {
  /** 是否执行成功 */
  ok: boolean;
  /** 端点事件 */
  events: SttEndpointEvent[];
  /** 当前是否处于语音段 */
  speaking: boolean;
  /** 错误码 */
  error?: string;
}

/** 空响应 */
const EMPTY_RESPONSE: SttEndpointResponse = { ok: false, events: [], speaking: false };

/** 回收过期会话 */
function pruneIdleSessions(now: number): void {
  for (const [id, session] of sessions) {
    if (now - session.touchedAt > SESSION_IDLE_TTL_MS) {
      sessions.delete(id);
    }
  }
}

/** 解析能量数组（非法项按 0 处理，避免整帧丢弃） */
function normalizeEnergies(raw: unknown): number[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .map((value) => (typeof value === 'number' && Number.isFinite(value) ? value : 0))
    .map((value) => Math.min(1, Math.max(0, value)));
}

/** STT 端点检测会话入口 */
export default async function (requestData: LogicFuncProps<SttEndpointResponse, SttEndpointRequest>) {
  const body = requestData.requestBody.body;
  const sessionId = typeof body?.sessionId === 'string' ? body.sessionId.trim() : '';
  if (!sessionId) {
    return { ...EMPTY_RESPONSE, error: 'invalid-session-id' };
  }
  const now = Date.now();
  pruneIdleSessions(now);

  if (body.action === 'start') {
    const options = body.options && typeof body.options === 'object' ? body.options : {};
    sessions.set(sessionId, { detector: createSttEndpointDetector(options), touchedAt: now });
    return { ok: true, events: [], speaking: false };
  }

  if (body.action === 'cancel') {
    sessions.delete(sessionId);
    return { ok: true, events: [], speaking: false };
  }

  const session = sessions.get(sessionId);
  if (!session) {
    return { ...EMPTY_RESPONSE, error: 'session-not-found' };
  }
  session.touchedAt = now;

  if (body.action === 'push') {
    const events: SttEndpointEvent[] = [];
    for (const energy of normalizeEnergies(body.energies)) {
      events.push(...session.detector.push(energy));
    }
    return { ok: true, events, speaking: session.detector.speaking };
  }

  if (body.action === 'finish') {
    const events = session.detector.flush();
    const speaking = session.detector.speaking;
    sessions.delete(sessionId);
    return { ok: true, events, speaking };
  }

  return { ...EMPTY_RESPONSE, error: 'invalid-action' };
}
