/**
 * usePetApiActionBridge — 对外 API 动作消费（主进程 pet-api:action → 渲染层执行 → 回执）。
 *
 * 动作需要访问动画元素、物理驱动器与睡眠链路，这些能力只在桌宠窗内；
 * 主进程把动作作为事件派发，本 hook 执行后按 requestId 回执结果。
 */
import { useCallback, useEffect, useRef } from 'react';
import type { PetDriverApiMoveInput, PetDriverApiThrowInput } from './usePetPhysicsDriver';

/** 主进程动作通道（与主进程事件桥同值） */
export const PET_API_ACTION_CHANNEL = 'pet-api:action';
/** 回执通道（与主进程事件桥同值） */
export const PET_API_REPLY_CHANNEL = 'pet-api:reply';

/** 动作事件负载 */
export interface PetApiActionEvent {
  /** 实例 id */
  petId: string;
  /** 动作类型 */
  type: 'anim' | 'playback' | 'position' | 'throw' | 'sleep' | 'wake' | 'balance';
  /** 请求 id（需要回执时携带） */
  requestId?: string;
  /** 动画名（anim） */
  name?: string;
  /** 动画资源地址（anim；优先于名称） */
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
  /** 抛掷力度（throw） */
  power?: number;
  /** 播放 id（playback） */
  playbackId?: string;
  /** 是否挂起等待结束（playback） */
  wait?: boolean;
  /** 挂起等待上限（playback，毫秒） */
  timeoutMs?: number;
}

/** 回执负载 */
export interface PetApiActionReply {
  /** 请求 id */
  requestId: string;
  /** 是否成功 */
  ok: boolean;
  /** 失败原因 */
  error?: string;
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

/** hook 入参 */
export interface UsePetApiActionBridgeOptions {
  /** 主实例 id */
  primaryPetId: string;
  /** 播放动画（返回是否可播；url 优先于 name） */
  playAnimation: (petId: string, name: string, url?: string) => boolean;
  /** 设置朝向（可选；facing 缺失时不改动） */
  setFacing?: (petId: string, facing: 'left' | 'right') => void;
  /** 读取播放状态（wait 为真时挂起至结束或超时） */
  readPlayback: (
    petId: string,
    playbackId: string,
    wait: boolean,
    timeoutMs: number,
  ) => Promise<PetApiActionReply['playback']>;
  /** 位置移动（归一化坐标 → 窗口内像素由本 hook 换算） */
  moveTo: (input: PetDriverApiMoveInput) => { x: number; y: number };
  /** 抛掷 */
  throwPet: (input: PetDriverApiThrowInput) => boolean;
  /** 睡下（返回是否成功；未配睡姿返回 false） */
  sleep: (petId: string) => boolean;
  /** 叫醒（幂等） */
  wake: (petId: string) => void;
  /** 余额刷新（事件总线派发） */
  refreshBalance: (petId: string) => void;
}

/** 收窄事件参数（主进程单对象下发；兼容数组包裹） */
const normalizeAction = (payload: unknown): PetApiActionEvent | null => {
  /** 单对象或数组首元素 */
  const raw = Array.isArray(payload) ? payload[0] : payload;
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  /** 收窄后的负载 */
  const event = raw as PetApiActionEvent;
  if (typeof event.type !== 'string' || typeof event.petId !== 'string') {
    return null;
  }
  return event;
};

/** 发送回执 */
const sendReply = (reply: PetApiActionReply): void => {
  window.electron?.ipcRenderer.sendMessage(PET_API_REPLY_CHANNEL, [reply]);
};

/** 归一化坐标夹取 0-1 */
const clampUnit = (value: unknown, fallback: number): number => {
  const num = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.min(1, Math.max(0, num));
};

/** 对外 API 动作消费（动画/播放查询/位置/抛掷/睡眠/余额） */
export const usePetApiActionBridge = (options: UsePetApiActionBridgeOptions): void => {
  /** 最新入参引用（事件闭包读取免依赖抖动） */
  const optionsRef = useRef(options);
  optionsRef.current = options;

  /** 按动作类型执行并返回回执内容 */
  const handleAction = useCallback(
    async (event: PetApiActionEvent): Promise<Omit<PetApiActionReply, 'requestId'>> => {
      /** 归一化实例 id */
      const petId = event.petId || optionsRef.current.primaryPetId;
      const current = optionsRef.current;

      if (event.type === 'anim') {
        /** 动画名与地址（至少一个非空） */
        const name = (event.name ?? '').trim();
        const url = (event.url ?? '').trim();
        if (!name && !url) {
          return { ok: false, error: 'invalid-anim' };
        }
        const played = current.playAnimation(petId, name || url, url || undefined);
        if (!played) {
          return { ok: false, error: 'anim-not-found' };
        }
        // info 朝向可选：仅在显式指定时改写，避免覆盖物理驱动的自然朝向
        if (event.facing === 'left' || event.facing === 'right') {
          current.setFacing?.(petId, event.facing);
        }
        return { ok: true, playbackId: `${petId}:${name || url}` };
      }

      if (event.type === 'playback') {
        /** 播放 id */
        const playbackId = (event.playbackId ?? '').trim();
        if (!playbackId) {
          return { ok: false, error: 'invalid-playback-id' };
        }
        /** 等待上限（wait 时生效） */
        const timeoutMs = Math.min(Math.max(Number(event.timeoutMs) || 5_000, 0), 30_000);
        const playback = await current.readPlayback(
          petId,
          playbackId,
          event.wait === true,
          timeoutMs,
        );
        if (!playback) {
          return { ok: false, error: 'playback-not-found' };
        }
        return { ok: true, playback };
      }

      if (event.type === 'position') {
        /** 归一化坐标 */
        const x = clampUnit(event.x, 0.5);
        const y = clampUnit(event.y, 0.5);
        /** 位置模式（非法值回退 direct） */
        const mode =
          event.mode === 'spring' || event.mode === 'line' || event.mode === 'direct'
            ? event.mode
            : 'direct';
        /** 换算窗口内像素并夹取 */
        const position = current.moveTo({
          petId,
          x: x * window.innerWidth,
          y: y * window.innerHeight,
          mode,
        });
        return { ok: true, position };
      }

      if (event.type === 'throw') {
        const thrown = current.throwPet({
          petId,
          angle: typeof event.angle === 'number' ? event.angle : 0,
          power: Math.min(Math.max(Number(event.power) || 1, 0), 5),
        });
        return thrown ? { ok: true } : { ok: false, error: 'throw-rejected' };
      }

      if (event.type === 'sleep') {
        return current.sleep(petId) ? { ok: true } : { ok: false, error: 'no-sleep-animations' };
      }

      if (event.type === 'wake') {
        current.wake(petId);
        return { ok: true };
      }

      if (event.type === 'balance') {
        current.refreshBalance(petId);
        return { ok: true };
      }

      return { ok: false, error: 'unsupported-type' };
    },
    [],
  );

  /** 动作订阅（挂载即生效；卸载解绑） */
  useEffect(() => {
    const unsubscribe = window.electron?.ipcRenderer.on(PET_API_ACTION_CHANNEL, (payload) => {
      /** 归一化动作 */
      const event = normalizeAction(payload);
      if (!event) {
        return;
      }
      void handleAction(event)
        .catch((err: unknown) => ({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        }))
        .then((result) => {
          if (!event.requestId) {
            return;
          }
          sendReply({ requestId: event.requestId, ...result });
        });
    });
    return () => {
      unsubscribe?.();
    };
  }, [handleAction]);
};
