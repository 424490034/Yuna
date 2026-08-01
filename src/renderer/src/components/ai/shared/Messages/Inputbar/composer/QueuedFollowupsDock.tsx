// info 跟进消息队列停靠组件
// info 基于 Cherry Studio QueuedFollowupsDock 设计迁移
// info 在输入框上方显示排队的跟进消息，支持拖拽排序、操控、编辑、移除、暂停/恢复排空

import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Tooltip } from 'antd';
import { Pause, Play, X, ChevronUp, GripVertical, Pencil } from 'lucide-react';
import type { FollowupQueueItem } from './useFollowupQueue';
import { ComposerToken } from './tokenView';
import type { ComposerInputTokenKind } from './types';

// info 检查是否为输入 Token 种类
const isComposerInputTokenKind = (kind: string): boolean => {
  const inputKinds = new Set([
    'file', 'model', 'knowledge', 'promptVariable', 'quote', 'folder', 'skill', 'agent', 'link', 'reference',
  ]);
  return inputKinds.has(kind);
};

// info 组件 Props
interface QueuedFollowupsDockProps {
  // info 队列项列表
  items: FollowupQueueItem[];
  // info 是否暂停排空
  paused: boolean;
  // info 切换暂停回调
  onTogglePause: () => void;
  // info 操控（将消息提到当前输入）回调
  onSteer: (id: string) => void;
  // info 编辑回调
  onEdit: (id: string) => void;
  // info 移除回调
  onRemove: (id: string) => void;
  // info 重新排序回调
  onReorder: (nextItems: FollowupQueueItem[]) => void;
}

// info 草稿 Token 芯片（只读展示）
function DraftTokenChips({ item, hasText }: { item: FollowupQueueItem; hasText: boolean }) {
  const tokens = (item.draft?.tokens ?? []).filter((token) =>
    isComposerInputTokenKind(token.kind),
  );
  if (tokens.length === 0) return null;
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: hasText ? 4 : 0 }}>
      {tokens.map((token) => (
        <ComposerToken
          key={token.id}
          token={{
            id: token.id,
            kind: token.kind as ComposerInputTokenKind,
            label: token.label,
            description: token.description,
            promptText: token.promptText,
            payload: token.payload,
          }}
        />
      ))}
    </div>
  );
}

// info 排除草稿 Token 获取纯文本
function excludeComposerDraftTokens(
  draft: FollowupQueueItem['draft'],
  shouldExclude: (token: FollowupQueueItem['draft']['tokens'][number]) => boolean,
): { text: string } {
  if (!draft) return { text: '' };
  const filteredTokens = draft.tokens.filter(shouldExclude);
  const allButText = new Set(filteredTokens.map((t) => t.promptText ?? ''));
  let text = draft.text;
  for (const promptText of allButText) {
    text = text.replace(promptText, '');
  }
  return { text: text.trim() };
}

// info 跟进队列行
function QueuedFollowupRow({
  item,
  dragging,
  onSteer,
  onEdit,
  onRemove,
}: {
  item: FollowupQueueItem;
  dragging: boolean;
  onSteer: (id: string) => void;
  onEdit: (id: string) => void;
  onRemove: (id: string) => void;
}) {
  const { t } = useTranslation();
  const previewText = item.draft
    ? excludeComposerDraftTokens(item.draft, (token) =>
        isComposerInputTokenKind(token.kind),
      ).text.trim()
    : item.payload.text;

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        borderRadius: 12,
        backgroundColor: 'rgba(0,0,0,0.03)',
        padding: '6px 8px',
      }}>
      <span
        aria-hidden
        data-dragging={dragging ? 'true' : 'false'}
        style={{
          display: 'flex',
          flexShrink: 0,
          cursor: 'grab',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'rgba(0,0,0,0.25)',
          opacity: dragging ? 1 : 0,
          transition: 'opacity 150ms',
        }}>
        <GripVertical size={16} />
      </span>
      <div style={{ minWidth: 0, flex: 1 }}>
        {previewText ? (
          <span
            style={{
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
              fontSize: 14,
            }}>
            {previewText}
          </span>
        ) : null}
        <DraftTokenChips item={item} hasText={Boolean(previewText)} />
      </div>
      <div
        style={{
          display: 'flex',
          flexShrink: 0,
          alignItems: 'center',
          gap: 2,
          color: 'rgba(0,0,0,0.25)',
          opacity: 0,
          transition: 'opacity 150ms',
        }}>
        <Tooltip placement="top" title={t('chat.input.followup_queue.steer')}>
          <Button
            type="text"
            size="small"
            style={{ width: 28, height: 28, padding: 0, boxShadow: 'none' }}
            aria-label={t('chat.input.followup_queue.steer')}
            onClick={() => onSteer(item.id)}>
            <ChevronUp size={16} />
          </Button>
        </Tooltip>
        <Tooltip placement="top" title={t('chat.input.followup_queue.edit')}>
          <Button
            type="text"
            size="small"
            style={{ width: 28, height: 28, padding: 0, boxShadow: 'none' }}
            aria-label={t('chat.input.followup_queue.edit')}
            onClick={() => onEdit(item.id)}>
            <Pencil size={16} />
          </Button>
        </Tooltip>
        <Tooltip placement="top" title={t('chat.input.followup_queue.remove')}>
          <Button
            type="text"
            size="small"
            style={{ width: 28, height: 28, padding: 0, boxShadow: 'none' }}
            aria-label={t('chat.input.followup_queue.remove')}
            onClick={() => onRemove(item.id)}>
            <X size={16} />
          </Button>
        </Tooltip>
      </div>
    </div>
  );
}

// info 跟进消息队列停靠组件
export function QueuedFollowupsDock({
  items,
  paused,
  onTogglePause,
  onSteer,
  onEdit,
  onRemove,
  onReorder: _onReorder,
}: QueuedFollowupsDockProps) {
  const { t } = useTranslation();

  if (items.length === 0) return null;

  return (
    <div
      style={{
        margin: '0 8px 6px 8px',
        borderRadius: 16,
        border: '0.5px solid rgba(0,0,0,0.08)',
        padding: 6,
        backdropFilter: 'blur(8px)',
        backgroundColor: 'rgba(255,255,255,0.88)',
      }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 6px 4px 6px',
        }}>
        <span style={{ color: 'rgba(0,0,0,0.45)', fontSize: 12 }}>
          {t('chat.input.followup_queue.title', { count: items.length })}
        </span>
        <Tooltip
          placement="top"
          title={
            paused
              ? t('chat.input.followup_queue.resume')
              : t('chat.input.followup_queue.pause')
          }>
          <Button
            type="text"
            size="small"
            style={{ width: 24, height: 24, padding: 0 }}
            aria-label={
              paused
                ? t('chat.input.followup_queue.resume')
                : t('chat.input.followup_queue.pause')
            }
            onClick={onTogglePause}>
            {paused ? <Play size={14} /> : <Pause size={14} />}
          </Button>
        </Tooltip>
      </div>
      <div style={{ maxHeight: 160, overflowY: 'auto' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {items.map((item) => (
            <QueuedFollowupRow
              key={item.id}
              item={item}
              dragging={false}
              onSteer={onSteer}
              onEdit={onEdit}
              onRemove={onRemove}
            />
          ))}
        </div>
      </div>
    </div>
  );
}