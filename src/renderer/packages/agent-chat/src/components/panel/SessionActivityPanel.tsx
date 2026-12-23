/**
 * SessionActivityPanel — 会话面板活动分区容器。
 *
 * 读取当前会话已登记的 sessionPanelActivities 分区，逐分区渲染标题、条目与折叠交互；
 * 无活动内容时不渲染任何节点，不占用会话面板布局。
 */
import type { TFunction } from '../../i18n';
import { SessionActivitySection } from './SessionActivitySection';
import { useSessionPanelActivities } from './useSessionPanelActivity';

/** 会话活动面板属性 */
export interface SessionActivityPanelProps {
  /** 当前会话线程 id */
  threadId: string | null;
  /** 当前工作区根目录 */
  workspaceRoot?: string | null;
  /** 翻译函数 */
  t: TFunction;
  /** 关闭浮层回调（goto 动作跳转后关闭面板） */
  dismissOverlay?: () => void;
}

/** 渲染当前会话全部活动分区 */
export function SessionActivityPanel({
  threadId,
  workspaceRoot = null,
  t,
  dismissOverlay,
}: SessionActivityPanelProps) {
  const entries = useSessionPanelActivities(threadId);
  if (entries.length === 0) {
    return null;
  }
  const close = dismissOverlay ?? (() => undefined);
  return (
    <div className="ref-session-activity-panel" data-session-panel-activities-root="">
      {entries.map(({ activity, items }) => (
        <SessionActivitySection
          key={activity.id}
          activityId={activity.id}
          title={activity.title()}
          items={items}
          threadId={threadId}
          workspaceRoot={workspaceRoot}
          t={t}
          dismissOverlay={close}
        />
      ))}
    </div>
  );
}
