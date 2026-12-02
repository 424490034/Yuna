/**
 * usePetApiEventBridge — 对外 API 事件消费（主进程 pet-api:event → 渲染层执行 → 回执）。
 *
 * 主进程不持有气泡/动画/LLM 能力：说话、碎碎念生成、对话一轮与气泡清理都在本窗口执行，
 * 执行结果按 requestId 经 pet-api:reply 回执，主进程据此返回给调用方。
 */
import { useCallback, useEffect, useRef } from 'react';
import type { PetChatAttachment, PetChatReply } from './petChatModel';

/** 主进程事件通道（与主进程事件桥同值） */
export const PET_API_EVENT_CHANNEL = 'pet-api:event';
/** 回执通道（与主进程事件桥同值） */
export const PET_API_REPLY_CHANNEL = 'pet-api:reply';

/** 主进程下发事件负载 */
export interface PetApiInboundEvent {
  /** 实例 id */
  petId: string;
  /** 事件类型 */
  type: 'say' | 'whisper' | 'bubble-clear' | 'anim' | 'sleep' | 'wake';
  /** 请求 id（需要回执时携带） */
  requestId?: string;
  /** 固定文本（say） */
  text?: string;
  /** 配图名（say） */
  image?: string;
  /** 气泡时长（毫秒；到时自动清理） */
  durationMs?: number;
  /** 联动动画名（say） */
  anim?: string;
  /** 是否念出（say） */
  speak?: boolean;
  /** 是否走对话通道生成回复（say） */
  chat?: boolean;
  /** 随本轮对话派发的附件（say + chat） */
  attachment?: PetChatAttachment;
}

/** 回执负载 */
export interface PetApiReplyOutbound {
  /** 请求 id */
  requestId: string;
  /** 是否成功 */
  ok: boolean;
  /** 失败原因 */
  error?: string;
  /** 生成/回复正文 */
  text?: string;
  /** 回复动作名 */
  action?: string;
  /** 回复配图名 */
  image?: string;
}

/** hook 入参 */
export interface UsePetApiEventBridgeOptions {
  /** 主实例 id（对外 API 缺省归属实例） */
  primaryPetId: string;
  /** 定向说话出口（主实例走编排气泡，次实例走路由队列） */
  say: (petId: string, text: string) => void;
  /** 定向气泡清理出口 */
  clear: (petId: string) => void;
  /** 单次动画点播出口 */
  playAnimation: (name: string) => void;
  /** 念出入口（可选；未注入时静默） */
  announce?: (text: string) => void;
  /** 生成一句碎碎念正文（失败返回空串） */
  generateWhisper: () => Promise<string>;
  /** 执行一轮对话并返回回复 */
  chatTurn: (
    text: string,
    petId: string,
    attachment?: PetChatAttachment,
  ) => Promise<PetChatReply>;
}

/** 收窄事件参数（主进程单对象下发；兼容数组包裹） */
const normalizeEvent = (payload: unknown): PetApiInboundEvent | null => {
  /** 单对象或数组首元素 */
  const raw = Array.isArray(payload) ? payload[0] : payload;
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  /** 收窄后的负载 */
  const event = raw as PetApiInboundEvent;
  if (typeof event.type !== 'string' || typeof event.petId !== 'string') {
    return null;
  }
  return event;
};

/** 发送回执（requestId 缺失时无需回执） */
const sendReply = (reply: PetApiReplyOutbound): void => {
  window.electron?.ipcRenderer.sendMessage(PET_API_REPLY_CHANNEL, [reply]);
};

/**
 * 订阅对外 API 事件并按类型执行；执行结果回执主进程
 *
 * 主实例文案统一走编排气泡（bubbleRouter 对主实例会被编排文本覆盖），
 * 因此说话/清理出口由宿主按实例注入，本 hook 不直接选通道。
 */
export const usePetApiEventBridge = (options: UsePetApiEventBridgeOptions): void => {
  /** 最新入参引用（事件闭包读取免依赖抖动） */
  const optionsRef = useRef(options);
  optionsRef.current = options;
  /** 气泡自动清理定时器（petId → 定时器） */
  const timersRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  /** 清理某实例的自动清理定时器 */
  const clearTimer = useCallback((petId: string) => {
    /** 已登记的定时器 */
    const timer = timersRef.current.get(petId);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(petId);
    }
  }, []);

  /** 按事件类型执行并返回回执内容 */
  const handleEvent = useCallback(
    async (event: PetApiInboundEvent): Promise<Omit<PetApiReplyOutbound, 'requestId'>> => {
      /** 归一化实例 id */
      const petId = event.petId || optionsRef.current.primaryPetId;

      if (event.type === 'bubble-clear') {
        clearTimer(petId);
        optionsRef.current.clear(petId);
        return { ok: true };
      }

      if (event.type === 'whisper') {
        /** 生成正文 */
        const text = await optionsRef.current.generateWhisper();
        if (!text) {
          return { ok: false, error: 'whisper-empty' };
        }
        optionsRef.current.say(petId, text);
        return { ok: true, text };
      }

      if (event.type === 'say') {
        /** 用户正文 */
        const text = (event.text ?? '').trim();
        if (!text) {
          return { ok: false, error: 'invalid-text' };
        }
        // info 对话通道：生成一轮回复（含记忆落盘与动作解析），气泡由本 hook 按回复呈现
        if (event.chat) {
          const reply = await optionsRef.current.chatTurn(text, petId, event.attachment);
          if (!reply.ok) {
            return { ok: false, error: reply.error ?? 'chat-failed' };
          }
          return {
            ok: true,
            text: reply.text,
            ...(reply.action ? { action: reply.action } : {}),
            ...(reply.image ? { image: reply.image } : {}),
          };
        }
        /** 固定文本投喂（配图名随后追加一行，便于直观看到配图标识） */
        optionsRef.current.say(petId, event.image ? `${text}\n（配图：${event.image}）` : text);
        if (event.anim) {
          optionsRef.current.playAnimation(event.anim);
        }
        if (event.speak) {
          optionsRef.current.announce?.(text);
        }
        // info 指定时长时到点收起气泡；同实例新气泡会先清旧定时器
        clearTimer(petId);
        if (typeof event.durationMs === 'number' && event.durationMs > 0) {
          timersRef.current.set(
            petId,
            setTimeout(() => {
              timersRef.current.delete(petId);
              optionsRef.current.clear(petId);
            }, event.durationMs),
          );
        }
        return { ok: true, text };
      }

      // info anim/sleep/wake 由动作通道承载，说话通道不处理
      return { ok: false, error: 'unsupported-type' };
    },
    [clearTimer],
  );

  /** 事件订阅（挂载即生效；卸载解绑并清理定时器） */
  useEffect(() => {
    /** 定时器映射（卸载清理用快照） */
    const timers = timersRef.current;
    const unsubscribe = window.electron?.ipcRenderer.on(PET_API_EVENT_CHANNEL, (payload) => {
      /** 归一化事件 */
      const event = normalizeEvent(payload);
      if (!event) {
        return;
      }
      void handleEvent(event)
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
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
    };
  }, [handleEvent]);
};
