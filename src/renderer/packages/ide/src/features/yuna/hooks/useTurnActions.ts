/**
 * 消息轮次动作编排：把菜单项可用性、复制、编辑重发、重试、回退与分叉接到现有回调。
 * 组件只拿 actionsFor / runAction，不关心各动作的落库细节。
 */
import { useCallback } from 'react';
import type { TFunction } from '../i18n';
import type { ChatMessage } from '../types/threadTypes';
import type { UserMessagePart } from '../utils/messageParts';
import {
  buildTurnActionAvailability,
  resolveRetryUserIndex,
  type TurnActionId,
  type TurnActionMenuItem,
} from '../utils/turnActionsCore';

/** hook 参数 */
export interface UseTurnActionsParams {
  /** 翻译函数 */
  t: TFunction;
  /** 当前展示消息 */
  messages: readonly ChatMessage[];
  /** 本线程是否等待回复 */
  awaitingReply: boolean;
  /** 平台 shell */
  shell: Window['yunaShell'] | undefined;
  /** 复用已有编辑重发入口 */
  onEditResend?: (
    userMessageIndex: number,
    content: string,
    parts?: UserMessagePart[],
    messageId?: string
  ) => void;
  /** 复用已有原样重发入口 */
  onRetryTurn?: (
    userMessageIndex: number,
    content: string,
    parts?: UserMessagePart[],
    messageId?: string
  ) => void;
  /** 打开回退面板 */
  onRewind: (messageId: string) => void;
  /** 从消息分叉 */
  onFork: (messageId: string) => void;
}

/** hook 返回值 */
export interface UseTurnActionsResult {
  /** 取指定消息的动作清单 */
  actionsFor: (index: number) => TurnActionMenuItem[];
  /** 执行动作 */
  runAction: (index: number, action: TurnActionId) => void;
}

/** 动作文案 key */
const LABEL_KEYS: Record<TurnActionId, string> = {
  copy: 'agent.turnActions.copy',
  edit: 'agent.turnActions.edit',
  retry: 'agent.turnActions.retry',
  rewind: 'agent.turnActions.rewind',
  fork: 'agent.turnActions.fork',
};

/** 写入剪贴板：优先平台通道，失败回落浏览器接口 */
async function writeClipboard(
  shell: Window['yunaShell'] | undefined,
  text: string
): Promise<void> {
  if (!text) {
    return;
  }
  try {
    if (shell) {
      await shell.invoke('clipboard:writeText', text);
      return;
    }
  } catch {
    // info 平台通道失败时继续尝试浏览器剪贴板
  }
  try {
    await navigator.clipboard?.writeText(text);
  } catch {
    // info 剪贴板不可用时静默，避免打断轮次操作
  }
}

/** 轮次动作编排 */
export function useTurnActions({
  t,
  messages,
  awaitingReply,
  shell,
  onEditResend,
  onRetryTurn,
  onRewind,
  onFork,
}: UseTurnActionsParams): UseTurnActionsResult {
  /** 取指定消息的动作清单 */
  const actionsFor = useCallback(
    (index: number): TurnActionMenuItem[] => {
      const message = messages[index];
      if (!message) {
        return [];
      }
      const retryUserIndex = resolveRetryUserIndex(messages, index);
      return buildTurnActionAvailability({
        role: message.role,
        persisted: Boolean(message.id),
        awaitingReply,
        hasContent: message.content.trim().length > 0,
        retryUserIndex,
      }).map((item) => ({ ...item, label: t(LABEL_KEYS[item.id]) }));
    },
    [awaitingReply, messages, t]
  );

  /** 执行动作；不可用动作直接忽略 */
  const runAction = useCallback(
    (index: number, action: TurnActionId) => {
      const message = messages[index];
      if (!message) {
        return;
      }
      const retryUserIndex = resolveRetryUserIndex(messages, index);
      const retryUser = retryUserIndex >= 0 ? messages[retryUserIndex] : undefined;
      switch (action) {
        case 'copy':
          void writeClipboard(shell, message.content);
          return;
        case 'edit':
          if (retryUser && retryUser.role === 'user') {
            onEditResend?.(retryUserIndex, retryUser.content, retryUser.parts, retryUser.id);
          }
          return;
        case 'retry':
          if (retryUser && retryUser.role === 'user') {
            onRetryTurn?.(retryUserIndex, retryUser.content, retryUser.parts, retryUser.id);
          }
          return;
        case 'rewind':
          if (message.id) {
            onRewind(message.id);
          }
          return;
        case 'fork':
          if (message.id) {
            onFork(message.id);
          }
          return;
        default:
          return;
      }
    },
    [messages, onEditResend, onFork, onRetryTurn, onRewind, shell]
  );

  return { actionsFor, runAction };
}
