// info 消息进入动画 hook 和工具函数
// info 检测新消息并返回 entering ID 集合，动画变体根据角色和消息样式确定
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

// info 空消息 ID 集合常量（共享引用避免重复创建）
const EMPTY_MESSAGE_ID_SET = new Set<string>();
// info 动画清除延迟（ms）— 动画完成后清除 entering 状态，略长于最慢动画（320ms）
const MESSAGE_ENTER_MOTION_CLEAR_DELAY_MS = 380;

// info 消息进入动画变体类型
export type MessageEnterMotionVariant =
  'user-inline' | 'user-bubble' | 'assistant';

/**
 * useMessageEnterMotionIds — 检测消息列表中的新消息并返回 entering ID 集合。
 *
 * 工作原理：
 * 1. useLayoutEffect 中维护 knownMessageIdsRef 记录已知消息 ID 集合
 * 2. 每次渲染时对比新旧消息列表，新增的消息 ID 加入 entering 集合
 * 3. 经过 MESSAGE_ENTER_MOTION_CLEAR_DELAY_MS 后自动清除 entering 状态
 * 4. scopeKey 变化时重置所有状态（用于话题切换等场景）
 */
export function useMessageEnterMotionIds({
  messages,
  scopeKey,
}: {
  messages: readonly { id: string; role: string }[];
  scopeKey: string;
}): ReadonlySet<string> {
  const knownMessageIdsRef = useRef<Set<string> | null>(null);
  const scopeKeyRef = useRef(scopeKey);
  const enteringMessageIdsRef =
    useRef<ReadonlySet<string>>(EMPTY_MESSAGE_ID_SET);
  const [enteringMessageIds, setEnteringMessageIds] =
    useState<ReadonlySet<string>>(EMPTY_MESSAGE_ID_SET);

  useLayoutEffect(() => {
    const nextKnownMessageIds = new Set(messages.map((message) => message.id));

    // info 首次渲染或 scopeKey 变化时，仅记录已知 ID 不触发 entering
    if (
      knownMessageIdsRef.current === null ||
      scopeKeyRef.current !== scopeKey
    ) {
      knownMessageIdsRef.current = nextKnownMessageIds;
      scopeKeyRef.current = scopeKey;
      // info 清除残留的 entering 状态
      if (enteringMessageIdsRef.current.size > 0) {
        enteringMessageIdsRef.current = EMPTY_MESSAGE_ID_SET;
        setEnteringMessageIds(EMPTY_MESSAGE_ID_SET);
      }
      return;
    }

    const previousMessageIds = knownMessageIdsRef.current;
    // info 筛选新增的 user/assistant 消息（排除 system 和 clear 类型）
    const nextEnteringIds = messages
      .filter(
        (message) =>
          (message.role === 'user' || message.role === 'assistant') &&
          !previousMessageIds.has(message.id),
      )
      .map((message) => message.id);

    knownMessageIdsRef.current = nextKnownMessageIds;

    if (nextEnteringIds.length === 0) {
      return;
    }

    const nextEnteringMessageIds = new Set(nextEnteringIds);
    enteringMessageIdsRef.current = nextEnteringMessageIds;
    setEnteringMessageIds(nextEnteringMessageIds);
  }, [messages, scopeKey]);

  // info 定时清除 entering 状态
  useEffect(() => {
    if (enteringMessageIds.size === 0) return;

    const timer = window.setTimeout(() => {
      enteringMessageIdsRef.current = EMPTY_MESSAGE_ID_SET;
      setEnteringMessageIds(EMPTY_MESSAGE_ID_SET);
    }, MESSAGE_ENTER_MOTION_CLEAR_DELAY_MS);

    return () => window.clearTimeout(timer);
  }, [enteringMessageIds]);

  return enteringMessageIds;
}

/**
 * getMessageEnterMotionVariant — 根据消息属性和状态确定动画变体。
 *
 * @param active - 是否正在进入动画期间
 * @param role - 消息角色（user/assistant）
 * @param messageStyle - 消息样式（inline/bubble），仅 user 消息有效
 * @param isMultiSelectMode - 是否多选模式（多选时禁用动画）
 * @returns 动画变体或 undefined（不播放动画）
 */
export function getMessageEnterMotionVariant({
  active,
  role,
  messageStyle,
  isMultiSelectMode,
}: {
  active: boolean;
  role: string;
  messageStyle: 'inline' | 'bubble';
  isMultiSelectMode: boolean;
}): MessageEnterMotionVariant | undefined {
  if (!active || isMultiSelectMode) return undefined;
  if (role === 'user')
    return messageStyle === 'bubble' ? 'user-bubble' : 'user-inline';
  if (role === 'assistant') return 'assistant';
  return undefined;
}

// info 动画变体 → CSS class 名映射
const MESSAGE_ENTER_MOTION_CLASS: Record<MessageEnterMotionVariant, string> = {
  'user-inline': 'animation-chat-message-enter-inline',
  'user-bubble': 'animation-chat-message-enter-bubble',
  assistant: 'animation-chat-message-enter-assistant',
};

/**
 * getMessageEnterMotionAttributes — 获取动画变体对应的 CSS class 名称。
 *
 * @param variant - 动画变体
 * @returns 包含 className 和 motion 标识的对象，或 undefined
 */
export function getMessageEnterMotionAttributes(
  variant: MessageEnterMotionVariant | undefined,
):
  | {
      className: string;
      motion: MessageEnterMotionVariant;
    }
  | undefined {
  if (!variant) return undefined;

  return {
    className: MESSAGE_ENTER_MOTION_CLASS[variant],
    motion: variant,
  };
}
