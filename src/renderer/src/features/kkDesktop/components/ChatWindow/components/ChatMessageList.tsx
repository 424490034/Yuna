/**
 * ChatMessageList — 对话消息列表（role 分左右、发送中指示、记忆窗口画线）。
 *
 * 画线位置由 splitHistoryByWindow 决定：线上为「会带上」的最近 N 轮，线下为更早的「不带上」轮次。
 */
import React, { useMemo } from 'react';
import type { PetChatMessage } from '../../WhalePet/hooks/petChatModel';
import { groupRounds, splitHistoryByWindow } from '../chatWindowModel';
import {
  AttachmentBadge,
  Bubble,
  EmptyHint,
  MessageList,
  RoundBlock,
  RoundDelete,
  SendingHint,
  WindowDivider,
} from '../chatWindow.styles';

/** 组件入参 */
export interface ChatMessageListProps {
  /** 历史消息（按追加顺序） */
  history: PetChatMessage[];
  /** 记忆轮数（画线阈值；0=全部不带上） */
  memoryRounds: number;
  /** 是否发送中 */
  sending: boolean;
  /** 删除一轮（二次确认由父级处理） */
  onDeleteRound: (ts: number) => void;
  /** 删除按钮文案（二次确认态由父级传入） */
  deleteLabel: (ts: number) => string;
}

/** 单轮渲染数据（含是否处于记忆窗口内） */
interface RoundView {
  /** 轮次时间戳 */
  ts: number;
  /** 用户消息 */
  user?: PetChatMessage;
  /** 桌宠消息 */
  assistant?: PetChatMessage;
  /** 是否在记忆窗口内 */
  carried: boolean;
}

/** 对话消息列表 */
export const ChatMessageList: React.FC<ChatMessageListProps> = ({
  history,
  memoryRounds,
  sending,
  onDeleteRound,
  deleteLabel,
}) => {
  /** 记忆窗口切分（画线依据） */
  const split = useMemo(
    () => splitHistoryByWindow(history, memoryRounds),
    [history, memoryRounds],
  );
  /** 窗口内轮次 ts 集合 */
  const carriedTs = useMemo(() => new Set(split.carried.map((item) => item.ts)), [split]);
  /** 轮次视图（保持追加顺序） */
  const rounds = useMemo<RoundView[]>(
    () =>
      groupRounds(history).map((round) => ({
        ...round,
        carried: carriedTs.has(round.ts),
      })),
    [history, carriedTs],
  );
  /** 画线下标（首个会带上轮次的位置；-1=全部不带上） */
  const dividerIndex = rounds.findIndex((round) => round.carried);
  /** 是否全部不带上 */
  const allDropped = dividerIndex === -1;

  if (rounds.length === 0) {
    return (
      <MessageList data-chat-list>
        <EmptyHint>和我说点什么吧～按下 T 可随时唤出我</EmptyHint>
      </MessageList>
    );
  }

  return (
    <MessageList data-chat-list>
      {allDropped && <WindowDivider>以上都不带上（记忆轮数为 0）</WindowDivider>}
      {rounds.map((round, index) => (
        <React.Fragment key={round.ts}>
          {!allDropped && index === dividerIndex && (
            <WindowDivider>以上不带上 · 以下会带上</WindowDivider>
          )}
          <RoundBlock data-chat-round>
            {round.user && (
              <Bubble $role="user">
                {round.user.text}
                {round.user.attachmentId && <AttachmentBadge>已发图</AttachmentBadge>}
              </Bubble>
            )}
            {round.assistant && <Bubble $role="assistant">{round.assistant.text}</Bubble>}
            <RoundDelete
              type="button"
              data-round-delete
              onClick={() => onDeleteRound(round.ts)}
              title="删除这一轮"
            >
              {deleteLabel(round.ts)}
            </RoundDelete>
          </RoundBlock>
        </React.Fragment>
      ))}
      {sending && <SendingHint>桌宠正在想…</SendingHint>}
    </MessageList>
  );
};
