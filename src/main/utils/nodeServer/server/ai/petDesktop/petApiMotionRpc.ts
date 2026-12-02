/**
 * petApiMotionRpc — 对外 API 动作与位置通道：anim / playback / position / throw。
 *
 * 动画播放、位置移动与抛掷都在桌宠窗内执行（动画元素与物理引擎在渲染层），
 * 主进程只做参数校验与事件派发，并按 requestId 取回执行结果。
 */
import type { LogicFuncProps } from '../../../router';
import { asNumber, asText, checkPetApiLock } from '../../../../petDesktop/petApiGuard';
import { requestPetApiReply } from '../../../../petDesktop/petApiEventBridge';

/** 动作派发等待上限（纯渲染执行） */
const MOTION_TIMEOUT_MS = 5_000;

/** 动作通道请求体 */
interface PetApiMotionBody {
  /** 动作（anim/position/throw/playback） */
  action?: string;
  /** 实例 id */
  petId?: string;
  /** 锁 id（anim/position/throw 必填） */
  lockId?: string;
  /** 动画名（anim） */
  name?: string;
  /** 动画资源地址（anim；与 name 二选一） */
  url?: string;
  /** 朝向（anim） */
  facing?: 'left' | 'right';
  /** 归一化 x（position，0-1） */
  x?: number;
  /** 归一化 y（position，0-1） */
  y?: number;
  /** 位置模式（position） */
  mode?: string;
  /** 抛掷角度（throw，度） */
  angle?: number;
  /** 抛掷力度倍率（throw） */
  power?: number;
  /** 播放 id（playback） */
  playbackId?: string;
  /** 是否挂起等待（playback） */
  wait?: boolean;
  /** 挂起等待上限（playback，毫秒） */
  timeoutMs?: number;
}

/** 动作通道响应体 */
export interface PetApiMotionResponse {
  /** 是否成功 */
  ok: boolean;
  /** 失败原因 */
  error?: string;
  /** 锁失效原因 */
  cause?: string;
  /** 播放 id（anim） */
  playbackId?: string;
  /** 夹取后坐标（position） */
  position?: { x: number; y: number };
  /** 播放状态（playback） */
  playback?: {
    currentTime: number;
    duration: number;
    paused: boolean;
    buffering: boolean;
    done: boolean;
  };
}

type PetApiMotionProps = LogicFuncProps<unknown, PetApiMotionBody>;

/** 位置模式集合（非法值回退 direct） */
const POSITION_MODES: ReadonlySet<string> = new Set(['direct', 'spring', 'line']);

/** 归一化坐标夹取到 0-1 */
const clampUnit = (value: number): number => Math.min(1, Math.max(0, value));

/** /ai/petApi/anim 入口：播放动画并返回播放 id */
export const handleAnim = async (
  requestData: PetApiMotionProps,
): Promise<PetApiMotionResponse> => {
  const body = requestData.requestBody?.body ?? {};
  /** 目标实例 */
  const petId = asText(body.petId) || 'main';
  /** 锁门禁 */
  const lockFailure = checkPetApiLock(petId, asText(body.lockId));
  if (lockFailure) {
    return lockFailure;
  }
  /** 动画名与资源地址（至少一个非空） */
  const name = asText(body.name);
  const url = asText(body.url);
  if (!name && !url) {
    return { ok: false, error: 'invalid-anim' };
  }
  // info url 仅放行本机素材静态路由（/pet-asset/ 前缀），拒绝任意远程/内网地址下发渲染层加载
  if (url && !url.startsWith('/pet-asset/')) {
    return { ok: false, error: 'invalid-anim' };
  }
  const reply = await requestPetApiReply(
    {
      petId,
      type: 'anim',
      ...(name ? { name } : {}),
      ...(url ? { url } : {}),
      ...(body.facing === 'left' || body.facing === 'right' ? { facing: body.facing } : {}),
    },
    MOTION_TIMEOUT_MS,
  );
  if (!reply.ok) {
    return { ok: false, error: reply.error ?? 'anim-failed' };
  }
  return { ok: true, playbackId: typeof reply.playbackId === 'string' ? reply.playbackId : '' };
};

/** /ai/petApi/playback 入口：读取真实播放状态（可挂起等待结束） */
export const handlePlayback = async (
  requestData: PetApiMotionProps,
): Promise<PetApiMotionResponse> => {
  const body = requestData.requestBody?.body ?? {};
  /** 播放 id */
  const playbackId = asText(body.playbackId);
  if (!playbackId) {
    return { ok: false, error: 'invalid-playback-id' };
  }
  /** 目标实例（播放状态由该实例的渲染层元素提供） */
  const petId = asText(body.petId) || 'main';
  /** 等待上限（wait 为真时按上限挂起） */
  const timeoutMs = Math.min(Math.max(asNumber(body.timeoutMs, 5_000), 0), 30_000);
  // info 播放状态由持有 video 元素的渲染层读取；等待在渲染层内完成，避免主进程轮询
  const reply = await requestPetApiReply(
    {
      petId,
      type: 'playback',
      playbackId,
      wait: body.wait === true,
      timeoutMs,
    },
    // info 挂起等待时按调用方上限 + 1s 余量，避免主进程先于渲染层超时
    body.wait === true ? timeoutMs + 1_000 : MOTION_TIMEOUT_MS,
  );
  if (!reply.ok) {
    return { ok: false, error: reply.error ?? 'playback-failed' };
  }
  /** 渲染层回传的播放状态 */
  const playback =
    reply.playback && typeof reply.playback === 'object'
      ? (reply.playback as PetApiMotionResponse['playback'])
      : undefined;
  if (!playback) {
    return { ok: false, error: 'playback-not-found' };
  }
  return { ok: true, playback };
};

/** /ai/petApi/position 入口：按归一化坐标移动（三模式） */
export const handlePosition = async (
  requestData: PetApiMotionProps,
): Promise<PetApiMotionResponse> => {
  const body = requestData.requestBody?.body ?? {};
  /** 目标实例 */
  const petId = asText(body.petId) || 'main';
  /** 锁门禁 */
  const lockFailure = checkPetApiLock(petId, asText(body.lockId));
  if (lockFailure) {
    return lockFailure;
  }
  /** 归一化坐标（缺省按 0.5 居中） */
  const x = clampUnit(asNumber(body.x, 0.5));
  const y = clampUnit(asNumber(body.y, 0.5));
  /** 位置模式（非法值回退 direct） */
  const mode = POSITION_MODES.has(asText(body.mode)) ? asText(body.mode) : 'direct';
  const reply = await requestPetApiReply(
    { petId, type: 'position', x, y, mode },
    MOTION_TIMEOUT_MS,
  );
  if (!reply.ok) {
    return { ok: false, error: reply.error ?? 'position-failed' };
  }
  /** 渲染层回传的夹取后坐标 */
  const position =
    reply.position && typeof reply.position === 'object'
      ? (reply.position as { x: number; y: number })
      : { x, y };
  return { ok: true, position };
};

/** /ai/petApi/throw 入口：给宠物施加初速度（物理接管） */
export const handleThrow = async (
  requestData: PetApiMotionProps,
): Promise<PetApiMotionResponse> => {
  const body = requestData.requestBody?.body ?? {};
  /** 目标实例 */
  const petId = asText(body.petId) || 'main';
  /** 锁门禁 */
  const lockFailure = checkPetApiLock(petId, asText(body.lockId));
  if (lockFailure) {
    return lockFailure;
  }
  /** 角度（度，任意值取模归一到 0-360） */
  const angle = ((asNumber(body.angle, 0) % 360) + 360) % 360;
  /** 力度倍率（夹取 0-5） */
  const power = Math.min(Math.max(asNumber(body.power, 1), 0), 5);
  const reply = await requestPetApiReply(
    { petId, type: 'throw', angle, power },
    MOTION_TIMEOUT_MS,
  );
  if (!reply.ok) {
    return { ok: false, error: reply.error ?? 'throw-failed' };
  }
  return { ok: true };
};

/** /ai/petApi/motion 统一入口（按 action 分派） */
export default async (requestData: PetApiMotionProps): Promise<PetApiMotionResponse> => {
  const body = requestData.requestBody?.body ?? {};
  /** 动作名 */
  const action = asText(body.action);
  if (action === 'anim') {
    return handleAnim(requestData);
  }
  if (action === 'playback') {
    return handlePlayback(requestData);
  }
  if (action === 'position') {
    return handlePosition(requestData);
  }
  if (action === 'throw') {
    return handleThrow(requestData);
  }
  return { ok: false, error: 'invalid-action' };
};
