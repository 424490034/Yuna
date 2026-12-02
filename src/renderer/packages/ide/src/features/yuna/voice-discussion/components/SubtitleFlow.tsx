/**
 * 字幕气泡流：用户右灰 / AI 左白气泡 + streamingText 实时气泡 + 识别失败重试行 +
 * 文件名胶囊卡 + PendingCard 内嵌 + 底部状态条 + 新内容自动滚动到底 + pending 定位请求滚动。
 */

import { useEffect, useMemo, useRef } from 'react';
import type {
  DiscussionMessage,
  DiscussionPhase,
  PendingFrameChange,
} from '../../../../../../../../shared/ide/discussionSettings';
import { useI18n } from '../../i18n';
import { PendingCard } from './PendingCard';

/** 字幕流入参 */
interface SubtitleFlowProps {
  /** 消息流 */
  messages: DiscussionMessage[];
  /** 进行中 AI 流式文本 */
  streamingText: string;
  /** 当前阶段 */
  phase: DiscussionPhase | 'idle';
  /** TTS 播放中 */
  speaking: boolean;
  /** 主对话 agent 工具调用中（底部状态条显示「正在查询…」） */
  agentWorking?: boolean;
  /** 进行中工具调用的角色（带角色时状态条显示「{角色名} 正在查询…」） */
  agentWorkingSpeaker?: DiscussionMessage['speaker'] | null;
  /** 播放进度句 id（≥0 时对最后一条 AI 消息高亮） */
  progressSentenceId: number;
  /** Pending 变更 */
  pending: PendingFrameChange | null;
  /** pending 定位请求计数（restore 命中 pending 时 +1，触发滚动到 PendingCard） */
  scrollPendingTick: number;
  /** 确认根问题变更 */
  onConfirmPending: (changeId: string, accept: boolean) => void | Promise<void>;
  /** 识别失败重试（原 segmentId 重传缓存音频） */
  onRetrySegment: (segmentId: string) => boolean;
}

/** 单条消息渲染（按 id/kind 分流：重试行 / 文件胶囊 / 用户气泡 / AI 气泡） */
function MessageBubble({
  message,
  speaking,
  highlight,
  onRetrySegment,
}: {
  /** 渲染的消息 */
  message: DiscussionMessage;
  /** TTS 播放中 */
  speaking: boolean;
  /** 是否为播放进度命中消息（AI 气泡高亮） */
  highlight: boolean;
  /** 识别失败重试 */
  onRetrySegment: (segmentId: string) => boolean;
}) {
  const { t } = useI18n();
  /** 重试点击（剥 err- 前缀后透传客户端） */
  const handleRetry = (): void => {
    onRetrySegment(message.id.slice(4));
  };
  // info 识别失败标记消息（err- 前缀）：重试行
  if (message.id.startsWith('err-')) {
    return (
      <div className="ref-vc-asrerr">
        <span className="ref-vc-asrerr-text">{message.text}</span>
        <button type="button" className="ref-vc-asrerr-retry" onClick={handleRetry}>
          {t('vc.retry')}
        </button>
      </div>
    );
  }
  // info 文件消息：文件名胶囊卡
  if (message.kind === 'file') {
    return (
      <div className="ref-vc-filepill">
        <span aria-hidden="true">📄</span>
        <span className="ref-vc-filepill-name">{message.text}</span>
      </div>
    );
  }
  // info 用户/AI 气泡（AI 气泡播放中高亮；AI 气泡带 speaker 时渲染角色名 chip）
  const isUser = message.role === 'user';
  return (
    <div
      className={`ref-vc-bub ${isUser ? 'ref-vc-bub--user' : 'ref-vc-bub--ai'}${!isUser && speaking && highlight ? ' is-speaking' : ''}`}
    >
      {!isUser && message.speaker && (
        <span className={`ref-vc-chip ref-vc-chip--${message.speaker.roleType}`}>{message.speaker.name}</span>
      )}
      {message.text}
    </div>
  );
}

/** 字幕流组件 */
export function SubtitleFlow({
  messages,
  streamingText,
  phase,
  speaking,
  agentWorking,
  agentWorkingSpeaker,
  progressSentenceId,
  pending,
  scrollPendingTick,
  onConfirmPending,
  onRetrySegment,
}: SubtitleFlowProps) {
  const { t } = useI18n();
  /** 滚动容器引用（自动滚动到底） */
  const flowRef = useRef<HTMLDivElement | null>(null);
  /** PendingCard 引用（pending 定位滚动） */
  const pendingRef = useRef<HTMLDivElement | null>(null);

  // info 新消息 / 流式增量 / pending 出现时自动滚动到底
  useEffect(() => {
    const el = flowRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length, streamingText, pending]);

  // info pending 定位请求：restore 命中时滚动到 PendingCard
  useEffect(() => {
    if (scrollPendingTick > 0) {
      pendingRef.current?.scrollIntoView({ block: 'center' });
    }
  }, [scrollPendingTick]);

  /** 最后一条 AI 消息 id（播放高亮定位） */
  const lastAssistantId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i]?.role === 'assistant') {
        return messages[i]?.id;
      }
    }
    return undefined;
  }, [messages]);

  /** 状态条文案：带角色查询中 / 通用查询中 / 收音中 / 可打断 / 播放中（无适用项则不渲染） */
  const statusText = agentWorking
    ? agentWorkingSpeaker
      ? t('vc.agentWorkingRole').replace('{name}', agentWorkingSpeaker.name)
      : t('vc.agentWorking')
    : phase === 'finalizing'
      ? t('vc.hearing')
      : phase === 'agent-speaking'
        ? t('vc.canInterrupt')
        : speaking
          ? t('vc.playing')
          : '';

  return (
    <div className="ref-vc-flow" ref={flowRef}>
      {messages.map((message) => (
        <MessageBubble
          key={message.id}
          message={message}
          speaking={speaking}
          highlight={message.id === lastAssistantId && progressSentenceId >= 0}
          onRetrySegment={onRetrySegment}
        />
      ))}
      {streamingText.length > 0 && <div className="ref-vc-bub ref-vc-bub--ai is-streaming">{streamingText}</div>}
      {pending && (
        <div ref={pendingRef}>
          <PendingCard key={pending.id} pending={pending} onConfirm={onConfirmPending} />
        </div>
      )}
      {statusText.length > 0 && <div className="ref-vc-flow-status">{statusText}</div>}
    </div>
  );
}
