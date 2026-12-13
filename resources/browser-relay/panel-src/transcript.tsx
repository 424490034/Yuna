// info 转录区渲染：正文气泡、可折叠思考与折叠后的步骤组
import {
  ArrowDown,
  Bot,
  Camera,
  Clock,
  Compass,
  FileText,
  ListChecks,
  MessageCircle,
  MousePointerClick,
  Search,
  Terminal,
  Type,
  Wrench,
} from 'lucide-react';
import type { ReactNode } from 'react';
import type { StepIcon } from './describe';
import type { StepRow, TimelineItem } from './timeline';

/** 图标类别到图标组件的映射 */
const ICONS: Record<StepIcon, ReactNode> = {
  click: <MousePointerClick size={13} />,
  type: <Type size={13} />,
  scroll: <ArrowDown size={13} />,
  navigate: <Compass size={13} />,
  screenshot: <Camera size={13} />,
  terminal: <Terminal size={13} />,
  file: <FileText size={13} />,
  search: <Search size={13} />,
  page: <FileText size={13} />,
  wait: <Clock size={13} />,
  agent: <Bot size={13} />,
  ask: <MessageCircle size={13} />,
  plan: <ListChecks size={13} />,
  tool: <Wrench size={13} />,
};

/** 单个工具步骤行 */
function StepLine({ row }: { row: StepRow }): ReactNode {
  const description = row.description;
  const label = row.status === 'running' ? description.live : description.done;
  return (
    <li className={`relay-step is-${row.status}`}>
      <span className="relay-step-icon">{ICONS[description.icon] ?? ICONS.tool}</span>
      <span className="relay-step-label">{label}</span>
      {row.status === 'running' ? <span className="relay-step-shimmer" aria-hidden="true" /> : null}
      {row.status === 'error' && row.error !== undefined ? <span className="relay-step-error">{row.error}</span> : null}
    </li>
  );
}

/** 转录区属性 */
export interface TranscriptProps {
  items: readonly TimelineItem[];
}

/** 转录区 */
export function Transcript(props: TranscriptProps): ReactNode {
  if (props.items.length === 0) {
    return (
      <ol className="relay-transcript">
        <li className="relay-empty">开始一段新对话吧</li>
      </ol>
    );
  }
  return (
    <ol className="relay-transcript">
      {props.items.map((item) => {
        switch (item.kind) {
          case 'user':
            return (
              <li key={item.key} className="relay-msg relay-msg-user">
                <span className="relay-msg-text">{item.text}</span>
              </li>
            );
          case 'reply':
            return (
              <li key={item.key} className={`relay-msg relay-msg-assistant${item.streaming ? ' is-streaming' : ''}`}>
                <span className="relay-msg-text">{item.text}</span>
              </li>
            );
          case 'thinking':
            return (
              <li key={item.key} className="relay-msg relay-msg-assistant">
                <details className="relay-thinking">
                  <summary>思考</summary>
                  <span className="relay-thinking-text">{item.text}</span>
                </details>
              </li>
            );
          case 'steps':
            return (
              <li key={item.key} className={`relay-steps${item.running ? ' is-running' : ''}`}>
                <div className="relay-steps-head">
                  <span className="relay-steps-count">{item.stepCount} 步</span>
                  {item.running ? <span className="relay-steps-live">执行中…</span> : null}
                </div>
                <ol className="relay-steps-list">
                  {item.rows.map((row) =>
                    row.kind === 'thought' ? (
                      <li key={row.id} className="relay-step-thought">
                        {row.thought}
                      </li>
                    ) : (
                      <StepLine key={row.id} row={row} />
                    ),
                  )}
                </ol>
              </li>
            );
          case 'stopped':
            return (
              <li key={item.key} className={`relay-stopped${item.reason === 'error' ? ' is-error' : ''}`}>
                {item.reason === 'aborted' ? '已停止' : '出错'}
                {item.message ? `：${item.message}` : ''}
              </li>
            );
          case 'divider':
            return (
              <li key={item.key} className="relay-divider">
                <span className="relay-divider-label">{item.label}</span>
                {item.detail ? <span className="relay-divider-detail">{item.detail}</span> : null}
              </li>
            );
          case 'marker':
            return (
              <li key={item.key} className="relay-marker">
                {item.label}
              </li>
            );
          default:
            return null;
        }
      })}
    </ol>
  );
}
