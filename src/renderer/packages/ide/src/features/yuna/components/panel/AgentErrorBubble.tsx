/**
 * AgentErrorBubble — 错误气泡正文渲染。
 *
 * 超过 8 行时折叠并显示 `… +N more lines`，点击展开全文；未超限直接展示。
 * 外层根样式由调用方提供（ref-md-root ref-md-root--chat-error）。
 */

import { useCallback, useMemo, useState } from 'react';

import { splitErrorBubbleLines } from './errorBubbleLines';

/** 错误气泡入参 */
export interface AgentErrorBubbleProps {
  /** 错误原文 */
  content: string;
}

/** 渲染错误气泡正文与折叠入口 */
export function AgentErrorBubble({ content }: AgentErrorBubbleProps) {
  // info 折叠视图仅在原文变化时重算
  const view = useMemo(() => splitErrorBubbleLines(content), [content]);
  // info 展开态：默认折叠，点击提示后永久展开
  const [expanded, setExpanded] = useState(false);
  const handleExpand = useCallback(() => setExpanded(true), []);
  const showHint = view.collapsed && !expanded;

  return (
    <>
      <div className="ref-error-body">{expanded ? content : view.visibleText}</div>
      {showHint ? (
        <button type="button" className="ref-error-more" onClick={handleExpand}>
          {`… +${view.hiddenLines} more lines`}
        </button>
      ) : null}
    </>
  );
}
