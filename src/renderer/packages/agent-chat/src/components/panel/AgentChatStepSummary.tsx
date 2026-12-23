/** AgentChatStepSummary — 在用量行上方逐条展示每个已完成工具步的一行摘要。 */

import { useAcpStepCaptions } from '../../hooks/useAcpStepCaptions';
import { useStepSummariesEnabled } from '../../hooks/useStepSummariesEnabled';

/** 摘要前缀标记（区分正文，具体颜色由 CSS 令牌控制） */
const STEP_SUMMARY_MARKER = '›';

/** 逐条工具步摘要：开关关闭或无摘要时整体不渲染 */
export function AgentChatStepSummary() {
  // info 显示开关（display.stepSummaries）；关闭时不请求也不展示
  const enabled = useStepSummariesEnabled();
  const lines = useAcpStepCaptions(enabled);
  if (!enabled || lines.length === 0) {
    return null;
  }
  return (
    <div className="ref-agent-step-summary" role="note">
      {lines.map((line) => (
        <div key={line.key} className="ref-agent-step-summary-row">
          <span className="ref-agent-step-summary-marker" aria-hidden>
            {STEP_SUMMARY_MARKER}
          </span>
          <span className="ref-agent-step-summary-text">{line.caption}</span>
        </div>
      ))}
    </div>
  );
}

export default AgentChatStepSummary;
