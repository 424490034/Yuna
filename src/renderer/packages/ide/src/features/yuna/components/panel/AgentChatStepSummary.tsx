/** AgentChatStepSummary — 在用量行上方展示最近一步工具的一行摘要。 */

import { useAcpStepCaption } from '../../hooks/useAcpStepCaption';

/** 摘要前缀标记（区分正文，具体颜色由 CSS 令牌控制） */
const STEP_SUMMARY_MARKER = '›';

/** 工具步摘要：无摘要时整体不渲染 */
export function AgentChatStepSummary() {
  const caption = useAcpStepCaption();
  if (!caption) {
    return null;
  }
  return (
    <div className="ref-agent-step-summary" role="note">
      <span className="ref-agent-step-summary-marker" aria-hidden>
        {STEP_SUMMARY_MARKER}
      </span>
      <span className="ref-agent-step-summary-text">{caption}</span>
    </div>
  );
}

export default AgentChatStepSummary;
