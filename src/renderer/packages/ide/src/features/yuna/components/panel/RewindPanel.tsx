/**
 * 回退面板：会话内消息缩略列表，定位高亮、键盘上下选择、Enter 确认。
 * 仅列出已落库消息（具备稳定 id），确认后由上层调用主进程回退通道。
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { TFunction } from '../../i18n';
import { isAsideChatMessage, type ChatMessage } from '../../types/threadTypes';

/** 组件参数 */
export interface RewindPanelProps {
  /** 当前展示消息 */
  messages: readonly ChatMessage[];
  /** 初始定位消息下标 */
  startIndex: number;
  /** 翻译函数 */
  t: TFunction;
  /** 落库中 */
  busy?: boolean;
  /** 确认回退到指定消息下标 */
  onConfirm: (index: number) => void;
  /** 取消 */
  onCancel: () => void;
}

/** 列表项：保留原始展示下标 */
interface RewindEntry {
  /** 展示下标 */
  index: number;
  /** 消息 */
  message: ChatMessage;
}

/** 生成缩略正文：折叠空白并截断 */
function toPreviewText(content: string): string {
  const normalized = content.replace(/\s+/g, ' ').trim();
  if (normalized.length <= 120) {
    return normalized;
  }
  return `${normalized.slice(0, 120)}…`;
}

/** 回退面板 */
export function RewindPanel({
  messages,
  startIndex,
  t,
  busy = false,
  onConfirm,
  onCancel,
}: RewindPanelProps) {
  // info 仅保留可回退的落库消息，跳过旁注卡片
  const entries = useMemo<RewindEntry[]>(
    () =>
      messages
        .map((message, index) => ({ message, index }))
        .filter(
          (entry) =>
            Boolean(entry.message.id) &&
            entry.message.display !== false &&
            !isAsideChatMessage(entry.message)
        ),
    [messages]
  );
  // info 当前选中项：默认回落到不晚于 startIndex 的最近一条落库消息
  const [selectedIndex, setSelectedIndex] = useState(() => {
    const preferred = entries.find((entry) => entry.index === startIndex);
    if (preferred) {
      return preferred.index;
    }
    for (let i = entries.length - 1; i >= 0; i -= 1) {
      if (entries[i]!.index <= startIndex) {
        return entries[i]!.index;
      }
    }
    return entries[0]?.index ?? -1;
  });
  // info 选中项节点，键盘切换后滚动到可视区域
  const activeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    activeRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [selectedIndex]);

  /** 按方向移动选中项 */
  const move = useCallback(
    (delta: number) => {
      if (entries.length === 0) {
        return;
      }
      const current = Math.max(0, entries.findIndex((entry) => entry.index === selectedIndex));
      const next = Math.min(entries.length - 1, Math.max(0, current + delta));
      setSelectedIndex(entries[next]!.index);
    },
    [entries, selectedIndex]
  );

  /** 键盘操作：上下选择，Enter 确认，Esc 取消 */
  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCancel();
        return;
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        if (selectedIndex >= 0 && !busy) {
          onConfirm(selectedIndex);
        }
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        move(-1);
        return;
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        move(1);
      }
    },
    [busy, move, onCancel, onConfirm, selectedIndex]
  );

  return (
    <div className="ref-rewind-overlay" role="presentation" onMouseDown={onCancel}>
      <div
        className="ref-rewind-panel"
        role="dialog"
        aria-modal="true"
        aria-label={t('agent.rewind.title')}
        tabIndex={-1}
        onMouseDown={(event) => event.stopPropagation()}
        onKeyDown={handleKeyDown}
        ref={(node) => node?.focus()}
      >
        <div className="ref-rewind-header">
          <span className="ref-rewind-title">{t('agent.rewind.title')}</span>
          <button
            type="button"
            className="ref-rewind-close"
            aria-label={t('agent.rewind.cancel')}
            onClick={onCancel}
          >
            ×
          </button>
        </div>
        <div className="ref-rewind-list" role="listbox" aria-label={t('agent.rewind.title')}>
          {entries.length === 0 ? (
            <div className="ref-rewind-empty">{t('agent.rewind.empty')}</div>
          ) : (
            entries.map((entry) => {
              const active = entry.index === selectedIndex;
              return (
                <button
                  key={entry.message.id}
                  ref={active ? activeRef : undefined}
                  type="button"
                  role="option"
                  aria-selected={active}
                  className={`ref-rewind-item ${active ? 'is-active' : ''}`}
                  data-rewind-index={entry.index}
                  onClick={() => setSelectedIndex(entry.index)}
                  onDoubleClick={() => !busy && onConfirm(entry.index)}
                >
                  <span className="ref-rewind-item__role">
                    {entry.message.role === 'user'
                      ? t('agent.rewind.user')
                      : t('agent.rewind.assistant')}
                  </span>
                  <span className="ref-rewind-item__text">{toPreviewText(entry.message.content)}</span>
                </button>
              );
            })
          )}
        </div>
        <div className="ref-rewind-footer">
          <span className="ref-rewind-hint">{t('agent.rewind.hint')}</span>
          <div className="ref-rewind-actions">
            <button type="button" className="ref-rewind-cancel" onClick={onCancel}>
              {t('agent.rewind.cancel')}
            </button>
            <button
              type="button"
              className="ref-rewind-confirm"
              disabled={busy || selectedIndex < 0}
              onClick={() => selectedIndex >= 0 && onConfirm(selectedIndex)}
            >
              {busy ? t('agent.rewind.confirming') : t('agent.rewind.confirm')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
