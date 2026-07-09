import { useCallback, useMemo, useRef, useState } from 'react';
import { useAIKKChatSend } from '../../../apis/ai/aiKK';
import { detectTone, emotionToMood } from '../../wallpaper/components/kk/utils/toneDetection';
import type { ToneType, MoodType } from '../types';
import type { KKDesktopMessageEvent } from '../types';

/** 创建消息 ID */
const createMessageId = (): string => `${Date.now()}-${Math.random().toString(16).slice(2)}`;

/** TTS 停顿标记正则，参考 kkclaw main.js 的 displayContent 过滤 */
const TTS_PAUSE_REGEX = /<#[\d.]+#>/g;

/** 清理展示内容中的 TTS 停顿标记和多余空白 */
const cleanDisplayContent = (content: string): string => {
  return content.replace(TTS_PAUSE_REGEX, '').replace(/\s+/g, ' ').trim();
};

/** 情绪对应的动态恢复时间（毫秒），参考 kkclaw index.html L1336-L1339 */
const EMOTION_RECOVERY_MS: Record<string, number> = {
  thinking: 8000,
  sad: 7000,
  fearful: 6000,
  happy: 5000,
  surprised: 5000,
  angry: 5000,
  calm: 5000,
  excited: 5000,
  love: 5000,
  focused: 5000,
};

/** 聊天 Hook 参数 */
interface UseKKDesktopChatOptions {
  /** 状态文字变更回调 */
  onStatusTextChange: (text: string) => void;
  /** 语气检测变更回调 */
  onToneChange: (tone: ToneType) => void;
  /** 心情变更回调（基于 AI 回复的 emotion 字段，含动态恢复时间） */
  onMoodChange: (mood: MoodType) => void;
  /** 心情恢复回调（延迟恢复到 idle，参数为延迟毫秒数） */
  onMoodRecovery: (delayMs: number) => void;
  /** 歌词字幕消息回调（AI 回复内容推送到字幕组件） */
  onLyricsMessage: (content: string, sender?: string) => void;
  /** 新消息通知回调（用于切换 talking 心情） */
  onNewMessage: () => void;
}

/** 聊天 Hook 返回值 */
export interface UseKKDesktopChatResult {
  /** 是否可以发送 */
  canSend: boolean;
  /** 是否正在发送 */
  sending: boolean;
  /** 发送消息 */
  sendMessage: (content?: string) => Promise<void>;
  /** 处理消息事件 */
  handleMessageEvent: (event: KKDesktopMessageEvent) => void;
  /** 处理错误状态 */
  handleErrorStatus: () => void;
}

/** 使用 KK 桌面聊天 */
export const useKKDesktopChat = (
  options: UseKKDesktopChatOptions,
): UseKKDesktopChatResult => {
  /** 发送状态 */
  const [sending, setSending] = useState(false);
  /** 已展示请求 ID */
  const displayedRequestIdsRef = useRef<Set<string>>(new Set());
  /** 聊天发送请求 */
  const [, triggerSendMessage] = useAIKKChatSend();
  /** 参数引用 */
  const optionsRef = useRef(options);
  optionsRef.current = options;

  /** 是否可以发送 */
  const canSend = useMemo(() => !sending, [sending]);

  /** 处理 AI 回复的通用逻辑（语气检测 + 心情映射 + TTS 标记过滤 + 字幕推送） */
  const processAIReply = useCallback(
    (content: string, emotion?: string, sender?: string) => {
      const displayContent = cleanDisplayContent(content);
      if (!displayContent) {
        return;
      }
      /** 语气检测 */
      const tone = detectTone(displayContent);
      optionsRef.current.onToneChange(tone);
      /** 推送到歌词字幕 */
      optionsRef.current.onLyricsMessage(displayContent, sender);
      /** 心情映射 + 动态恢复时间 */
      const mood = emotion ? emotionToMood(emotion) : 'calm';
      optionsRef.current.onMoodChange(mood);
      const recoveryMs = EMOTION_RECOVERY_MS[emotion ?? ''] ?? 5000;
      optionsRef.current.onMoodRecovery(recoveryMs);
    },
    [],
  );

  /** 处理消息事件（参考 kkclaw：只展示 agent-response，跳过 user-message 和 system-message） */
  const handleMessageEvent = useCallback(
    (event: KKDesktopMessageEvent) => {
      /** new-message 事件：切换 talking 心情 */
      if (event.type === 'user-message') {
        optionsRef.current.onNewMessage();
        return;
      }
      if (event.type !== 'agent-response') {
        return;
      }
      if (
        event.payload.requestId &&
        displayedRequestIdsRef.current.has(event.payload.requestId)
      ) {
        return;
      }
      const displayContent = cleanDisplayContent(event.payload.content ?? '');
      if (displayContent && event.payload.requestId) {
        displayedRequestIdsRef.current.add(event.payload.requestId);
      }
      if (displayContent) {
        processAIReply(displayContent, event.payload.emotion, event.payload.sender);
      }
      setSending(false);
      optionsRef.current.onStatusTextChange('');
    },
    [processAIReply],
  );

  /** 处理错误状态 */
  const handleErrorStatus = useCallback(() => {
    setSending(false);
  }, []);

  /** 发送消息 */
  const sendMessage = useCallback(
    async (content?: string) => {
      const nextMessage = content?.trim();
      if (!nextMessage || sending) {
        return;
      }
      const requestId = createMessageId();
      setSending(true);
      optionsRef.current.onStatusTextChange('');
      optionsRef.current.onMoodChange('thinking');
      try {
        const response = await triggerSendMessage({
          data: { message: nextMessage, requestId },
        });
        if (response?.data?.success) {
          return;
        }
        setSending(false);
        optionsRef.current.onStatusTextChange(response?.data?.error ?? '消息发送失败');
      } catch (error) {
        setSending(false);
        optionsRef.current.onStatusTextChange(error instanceof Error ? error.message : '消息发送失败');
      }
    },
    [sending, triggerSendMessage],
  );

  return {
    canSend,
    sending,
    sendMessage,
    handleMessageEvent,
    handleErrorStatus,
  };
};
