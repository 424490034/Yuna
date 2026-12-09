/**
 * ChatList — 对话历史列表（加载更早 / 记忆分界线 / 空态 / 按轮渲染）。
 */
import React, { Fragment } from 'react';
import type { ChatPanelRound, ChatPanelSpeaking } from '../types';
import {
  Hint,
  ListArea,
  MemoryLine,
  MemoryNote,
  OlderButton,
  OlderNote,
  OlderRow,
} from '../chatPanel.styles';
import { ChatRoundItem } from './ChatRoundItem';

/** 组件入参 */
export interface ChatListProps {
  /** 全部轮次（用于空态判断） */
  rounds: ChatPanelRound[];
  /** 当前展示轮次 */
  visibleRounds: ChatPanelRound[];
  /** 是否还有更早轮次 */
  hasOlder: boolean;
  /** 加载更早 */
  onShowOlder: () => void;
  /** 读取中 */
  loading: boolean;
  /** 记忆分界线下标（null=不画） */
  memoryLineIndex: number | null;
  /** 上下文记忆轮数 */
  memoryRounds?: number;
  /** 记忆分界线引用（工具栏「记忆线」滚动定位） */
  memoryLineRef: React.RefObject<HTMLDivElement | null>;
  /** 多选模式 */
  selecting: boolean;
  /** 已勾选 ts */
  selected: number[];
  /** 勾选切换 */
  onToggleSelect: (ts: number) => void;
  /** 实例素材包根 */
  packRoot: string;
  /** 宠物头像地址 */
  avatarSrc?: string;
  /** 放大图片 */
  onOpenImage: (url: string) => void;
  /** 朗读 */
  onSpeak: (ts: number, text: string) => void;
  /** 重演动作 */
  onPlayAction: (name: string) => void;
  /** 正在朗读的轮 */
  speaking: ChatPanelSpeaking | null;
}

/** 对话历史列表 */
export const ChatList: React.FC<ChatListProps> = ({
  rounds,
  visibleRounds,
  hasOlder,
  onShowOlder,
  loading,
  memoryLineIndex,
  memoryRounds,
  memoryLineRef,
  selecting,
  selected,
  onToggleSelect,
  packRoot,
  avatarSrc,
  onOpenImage,
  onSpeak,
  onPlayAction,
  speaking,
}) => {
  if (rounds.length === 0) {
    return (
      <ListArea>
        <Hint>{loading ? '加载中…' : '还没有聊过天'}</Hint>
      </ListArea>
    );
  }

  return (
    <ListArea>
      <OlderRow>
        {hasOlder ? (
          <OlderButton type="button" onClick={onShowOlder}>
            加载更早
          </OlderButton>
        ) : (
          <OlderNote>已经到底了</OlderNote>
        )}
      </OlderRow>
      {visibleRounds.map((round, index) => (
        <Fragment key={round.ts}>
          {memoryLineIndex !== null && index === memoryLineIndex ? (
            <MemoryLine ref={memoryLineRef}>
              <MemoryNote>{`以下 ${memoryRounds ?? 0} 轮进入桌宠的记忆`}</MemoryNote>
            </MemoryLine>
          ) : null}
          <ChatRoundItem
            round={round}
            packRoot={packRoot}
            avatarSrc={avatarSrc}
            selecting={selecting}
            selected={selected.includes(round.ts)}
            onToggleSelect={onToggleSelect}
            onOpenImage={onOpenImage}
            onSpeak={onSpeak}
            onPlayAction={onPlayAction}
            speaking={speaking}
          />
        </Fragment>
      ))}
    </ListArea>
  );
};
