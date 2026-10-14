// info ACP 会话行待确认标记（T25）：订阅 acpStreamStore 全表挂起权限，无挂起不渲染
// info 会话列表「待确认」标记（AgentSidebarThreadItem / ThreadItem 共用）

import { memo } from 'react';
import { useAcpPendingMap } from '../../utils/acpStreamStore';
import { useI18n } from '../../i18n';
import { PendingMark } from './acpThreadPendingMark.styles';

/** 会话行「待确认」标记：该线程存在挂起权限时渲染 pill */
export const AcpThreadPendingMark = memo(function AcpThreadPendingMark(props: { threadId: string }) {
  const { t } = useI18n();
  const pending = useAcpPendingMap();
  if (!pending.has(props.threadId)) {
    return null;
  }
  return <PendingMark>{t('agent.acp.threadPending')}</PendingMark>;
});
