// info 历史会话列表：展示、新建与切换；切换时重建当前转录
import { History, Plus, RefreshCw } from 'lucide-react';
import type { ReactNode } from 'react';
import type { PanelPastSession } from './types';

/** 会话列表属性 */
export interface SessionListProps {
  sessions: readonly PanelPastSession[];
  /** 当前会话键（用于高亮） */
  activeId: string;
  /** 是否正在加载 */
  loading: boolean;
  onSelect(id: string): void;
  onNew(): void;
  onRefresh(): void;
  onClose(): void;
}

/** 会话时间格式化 */
function formatTime(modified: number): string {
  const date = new Date(modified);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hour = String(date.getHours()).padStart(2, '0');
  const minute = String(date.getMinutes()).padStart(2, '0');
  return `${month}-${day} ${hour}:${minute}`;
}

/** 历史会话面板 */
export function SessionList(props: SessionListProps): ReactNode {
  return (
    <section className="relay-card" aria-label="历史会话">
      <div className="relay-session-head">
        <h2 className="relay-card-title">
          <History size={14} /> 历史会话
        </h2>
        <div className="relay-session-actions">
          <button type="button" className="relay-icon-btn" aria-label="刷新历史会话" title="刷新" disabled={props.loading} onClick={props.onRefresh}>
            <RefreshCw size={14} className={props.loading ? 'is-spinning' : undefined} />
          </button>
          <button type="button" className="relay-icon-btn" aria-label="新建会话" title="新建" onClick={props.onNew}>
            <Plus size={14} />
          </button>
          <button type="button" className="relay-icon-btn" aria-label="收起历史会话" title="收起" onClick={props.onClose}>
            ×
          </button>
        </div>
      </div>
      {props.sessions.length === 0 ? (
        <p className="relay-status">{props.loading ? '正在加载…' : '暂无历史会话'}</p>
      ) : (
        <ol className="relay-history">
          {props.sessions.map((session) => (
            <li key={session.id}>
              <button
                type="button"
                className={`relay-history-item${session.id === props.activeId ? ' is-active' : ''}`}
                onClick={() => props.onSelect(session.id)}
              >
                <span className="relay-history-title">{session.title || '未命名会话'}</span>
                <span className="relay-history-prompt">{session.prompt || session.cwd}</span>
                <span className="relay-history-time">{formatTime(session.modified)}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
