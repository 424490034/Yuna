/**
 * 自动审批盾牌标注：工具行标题行的风险徽标。
 * 数据来自线程自动审批审查记录（AutoReviewBadgesContext 下发，面板层单点订阅），
 * 无记录时不渲染；有记录时按裁决着色并展示 title 说明。
 */
import { memo, useContext, useMemo } from 'react';
import { AutoReviewBadgesContext } from '../../context/AutoReviewBadgesContext';
import type { AutoReviewBadgeView } from '../../hooks/useAutoReviewBadges';

/** 徽标语义态（着色与文案） */
type BadgeTone = 'neutral' | 'amber' | 'red' | 'exempt' | 'failed';

/** 由审查视图推导单个调用的徽标语义态 */
function toneOf(view: AutoReviewBadgeView, callId: string): BadgeTone {
  if (view.kind === 'exempt') return 'exempt';
  if (view.kind === 'failed') {
    // info 失败被允许/已答或无人可问时不带底色；用户拒绝带红
    return view.userDecision === 'rejected' ? 'red' : 'failed';
  }
  const call = view.calls.get(callId);
  if (call === undefined) return 'neutral';
  if (call.outcome === 'deny') return 'red';
  if (call.risk === 'high') return 'amber';
  return 'neutral';
}

/** 由审查视图推导 title 说明文案（读取器需要 i18n 前先按中文固定文案） */
function titleOf(view: AutoReviewBadgeView, callId: string): string {
  if (view.kind === 'exempt') return '已放行：安全操作';
  if (view.kind === 'failed') {
    if (view.userDecision === 'allowed') return '用户已允许';
    if (view.userDecision === 'rejected') return '用户已拒绝';
    if (view.userDecision === 'unavailable') return '自动授权失败';
    return '审查未完成';
  }
  const call = view.calls.get(callId);
  if (call === undefined) return '';
  if (call.outcome === 'deny') {
    const approval = call.userApproval === 'forbidden' ? '与指令冲突' : (call.risk ?? '');
    return `已拒绝：${approval}${call.rationale ? `（${call.rationale}）` : ''}`;
  }
  return `已放行：${call.risk ?? ''}`;
}

type Props = {
  /** 被标注的工具调用 id */
  callId?: string;
};

/**
 * 工具行自动审批盾牌：按审查记录着色的一枚内联徽标。
 * @param props 工具调用 id
 * @returns 徽标或 null（无记录/无 callId）
 */
export const AutoReviewBadge = memo(function AutoReviewBadge({ callId }: Props) {
  const badges = useContext(AutoReviewBadgesContext);
  /** callId → 审查视图反查表（状态引用稳定，仅记录变化时重建） */
  const byCallId = useMemo(() => {
    const map = new Map<string, AutoReviewBadgeView>();
    for (const view of badges.byMessage.values()) {
      for (const id of view.calls.keys()) {
        map.set(id, view);
      }
    }
    return map;
  }, [badges.byMessage]);
  if (!callId) return null;
  const view = byCallId.get(callId);
  if (view === undefined) return null;
  const tone = toneOf(view, callId);
  const title = titleOf(view, callId);
  return (
    <span
      className={`ref-auto-review-badge ref-auto-review-badge--${tone}`}
      title={title}
      aria-label={`自动审批：${title}`}
    >
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
        <path d="M12 3l7 3v5c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6l7-3z" strokeLinejoin="round" />
        {tone === 'failed' ? <path d="M4 4l16 16" strokeLinecap="round" /> : null}
      </svg>
    </span>
  );
});
