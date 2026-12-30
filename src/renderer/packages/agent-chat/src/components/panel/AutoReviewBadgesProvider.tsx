/**
 * 自动审批盾牌数据 Provider：面板层单点订阅线程审查记录，
 * 经 context 下发给全部工具卡（避免每卡重复订阅）。
 */
import type { ReactNode } from 'react';
import { useMemo } from 'react';
import { AutoReviewBadgesContext } from '../../context/AutoReviewBadgesContext';
import { useAutoReviewBadges } from '../../hooks/useAutoReviewBadges';

type Props = {
  /** 当前线程 id（空串不订阅） */
  threadId: string;
  /** 子树 */
  children: ReactNode;
};

/** 盾牌数据 Provider */
export function AutoReviewBadgesProvider({ threadId, children }: Props) {
  const state = useAutoReviewBadges(threadId.trim() !== '' ? threadId : null);
  const value = useMemo(
    () => state,
    // info 状态引用由 hook 的发布门控保证稳定（无新事件不换引用）
    [state],
  );
  return <AutoReviewBadgesContext.Provider value={value}>{children}</AutoReviewBadgesContext.Provider>;
}
