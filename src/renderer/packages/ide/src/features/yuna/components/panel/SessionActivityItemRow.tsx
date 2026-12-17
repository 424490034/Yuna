/**
 * SessionActivityItemRow — 会话面板活动列表的单行渲染。
 *
 * 行结构：状态图标/自定义图标 → 主文本 → 计时或状态标签；可选停止按钮（两次确认）、
 * 行尾动作槽与展开箭头。状态/详情/内容/动作槽按活动 id 走 keyed 槽位出口。
 */
import { useCallback, useMemo } from 'react';
import type { TFunction } from '../../i18n';
import { PluginSlotOutlet } from '../../extensions/PluginSlotOutlet';
import type { PluginSlotContext } from '../../extensions/pluginSlotsCore';
import {
  IconArchive,
  IconArrowUpRight,
  IconCheckCircle,
  IconChevron,
  IconCloseSmall,
  IconPause,
  IconStop,
  IconSync,
  IconWarning,
} from '../common/icons';
import {
  activityRowTime,
  activityStatusLabel,
  formatActivityDuration,
  formatActivityTokens,
  isActivityActiveStatus,
} from './sessionActivityModel';
import type {
  SessionActivityItem,
  SessionActivityStatus,
} from './sessionActivityModel';

/** 停止按钮交互状态 */
export type ActivityStopState = 'idle' | 'armed' | 'failed';

/** 单行属性 */
export interface SessionActivityItemRowProps {
  /** 活动 id（keyed 槽位键） */
  activityId: string;
  /** 活动条目 */
  item: SessionActivityItem;
  /** 当前会话线程 id */
  threadId: string | null;
  /** 当前工作区根目录 */
  workspaceRoot: string | null;
  /** 是否展开内容区 */
  expanded: boolean;
  /** 是否正在停止 */
  stopping: boolean;
  /** 停止按钮状态 */
  stopState: ActivityStopState;
  /** 当前时间戳 */
  now: number;
  /** 翻译函数 */
  t: TFunction;
  /** 切换展开 */
  onToggleExpand: () => void;
  /** 点击停止按钮 */
  onPressStop: () => void;
  /** 鼠标离开行时解除停止确认 */
  onDisarmStop: () => void;
  /** 打开浮层关闭回调（goto 动作使用） */
  dismissOverlay: () => void;
}

/** 状态图标（缺省字形） */
function StatusGlyph({ status }: { status: SessionActivityStatus }) {
  switch (status) {
    case 'running':
      return <IconSync className="ref-session-activity-status-icon is-spin" />;
    case 'attention':
      return <IconWarning className="ref-session-activity-status-icon" />;
    case 'waiting':
      return <IconPause className="ref-session-activity-status-icon" />;
    case 'done':
      return <IconCheckCircle className="ref-session-activity-status-icon" />;
    case 'failed':
      return <IconCloseSmall className="ref-session-activity-status-icon" />;
    case 'canceled':
      return <IconStop className="ref-session-activity-status-icon" />;
    default:
      return <IconArchive className="ref-session-activity-status-icon" />;
  }
}

/** 构造悬停标题（详情描述 + 用量） */
function buildRowTitle(item: SessionActivityItem, t: TFunction, rowTime: string | undefined): string {
  const parts: string[] = [];
  const details = item.details;
  const title = details?.title === null ? undefined : (details?.title ?? item.text);
  if (title) {
    parts.push(title);
  }
  if (details?.statusText) {
    parts.push(details.statusText);
  } else if (rowTime) {
    parts.push(rowTime);
  }
  if (details?.description && details.description.length > 0) {
    parts.push(...details.description);
  }
  const usage = details?.usage;
  if (usage?.tokens !== undefined) {
    parts.push(formatActivityTokens(usage.tokens, t));
  }
  if (usage?.durationMs !== undefined && !isActivityActiveStatus(item.status)) {
    parts.push(formatActivityDuration(usage.durationMs, t));
  }
  return parts.join('\n');
}

/** 渲染一条会话活动项 */
export function SessionActivityItemRow({
  activityId,
  item,
  threadId,
  workspaceRoot,
  expanded,
  stopping,
  stopState,
  now,
  t,
  onToggleExpand,
  onPressStop,
  onDisarmStop,
  dismissOverlay,
}: SessionActivityItemRowProps) {
  const action = item.action;
  const isExpand = action?.kind === 'expand';
  const isGoto = action?.kind === 'goto';
  const interactive = isExpand || isGoto;
  const rowTime = activityRowTime(item.status, item.time, now, t);
  const trailingTime = stopping ? t('agent.sessionActivity.stop.stopping') : rowTime;
  const statusLabel = stopping
    ? t('agent.sessionActivity.stop.stopping')
    : (item.details?.statusText ?? activityStatusLabel(item.status, t));
  const slotContext = useMemo<PluginSlotContext>(
    () => ({ threadId, workspaceRoot, activeWorkflowId: null, t }),
    [threadId, workspaceRoot, t],
  );
  const rowTitle = useMemo(() => buildRowTitle(item, t, rowTime), [item, t, rowTime]);
  const handleBodyClick = useCallback((): void => {
    if (action?.kind === 'goto') {
      action.onClick();
      dismissOverlay();
    } else {
      onToggleExpand();
    }
  }, [action, dismissOverlay, onToggleExpand]);
  const handlePointerLeave = useCallback((): void => {
    if (stopState === 'armed') {
      onDisarmStop();
    }
  }, [onDisarmStop, stopState]);

  const statusNode = item.icon === undefined ? (
    <PluginSlotOutlet
      slotId="conversation.session.panel.activity.item.status"
      entryKey={activityId}
      context={slotContext}
      ownerProps={{ itemId: item.id, status: item.status }}
      fallback={<StatusGlyph status={item.status} />}
    />
  ) : (
    <img
      className="ref-session-activity-item-icon"
      src={item.icon}
      alt=""
      aria-hidden="true"
      width={16}
      height={16}
      draggable={false}
      data-activity-item-icon=""
    />
  );

  const bodyContent = (
    <>
      <span className="ref-session-activity-status-slot" role="img" aria-label={statusLabel} data-activity-status-slot="">
        {statusNode}
      </span>
      <span className="ref-session-activity-text" data-activity-text="">
        {item.text}
      </span>
      {trailingTime !== undefined ? (
        <span className="ref-session-activity-time" data-activity-time="">
          {trailingTime}
        </span>
      ) : null}
    </>
  );

  const stopTitle =
    stopState === 'armed'
      ? t('agent.sessionActivity.stop.confirm')
      : stopState === 'failed'
        ? t('agent.sessionActivity.stop.failed')
        : t('agent.sessionActivity.stop');
  const gotoArrow = isGoto ? <IconArrowUpRight className="ref-session-activity-goto" /> : undefined;

  return (
    <li className="ref-session-activity-item" data-activity-item={item.id}>
      <div
        className={`ref-session-activity-row ${interactive ? 'is-interactive' : ''}`}
        data-activity-row={item.id}
        data-activity-status={item.status}
        onPointerLeave={handlePointerLeave}
      >
        {interactive ? (
          <button
            type="button"
            className="ref-session-activity-row-body"
            title={rowTitle}
            aria-expanded={isExpand ? expanded : undefined}
            onClick={handleBodyClick}
          >
            {bodyContent}
          </button>
        ) : (
          <span className="ref-session-activity-row-body" title={rowTitle}>
            {bodyContent}
          </span>
        )}
        {item.onStop && isActivityActiveStatus(item.status) ? (
          <button
            type="button"
            className={`ref-session-activity-stop ${stopState === 'armed' ? 'is-armed' : ''} ${stopState === 'failed' ? 'is-failed' : ''}`}
            data-stop-state={stopState}
            title={stopTitle}
            aria-label={stopTitle}
            disabled={stopping}
            onClick={onPressStop}
          >
            {stopState === 'armed'
              ? <span className="ref-session-activity-stop-label">{t('agent.sessionActivity.stop')}</span>
              : stopState === 'failed'
                ? <span className="ref-session-activity-stop-label">{t('agent.sessionActivity.stop.failed')}</span>
                : <IconStop className="ref-session-activity-stop-icon" />}
          </button>
        ) : null}
        <span className="ref-session-activity-actions" data-activity-actions="">
          <PluginSlotOutlet
            slotId="conversation.session.panel.activity.item.actions"
            entryKey={activityId}
            context={slotContext}
            ownerProps={{ itemId: item.id, status: item.status, dismissOverlay }}
            fallback={gotoArrow}
          />
        </span>
        {isExpand ? (
          <span className="ref-session-activity-expand" aria-hidden="true" data-activity-action="expand">
            <IconChevron className={`ref-session-activity-chevron ${expanded ? 'is-open' : ''}`} />
          </span>
        ) : null}
      </div>
      <PluginSlotOutlet
        slotId="conversation.session.panel.activity.item.details"
        entryKey={activityId}
        context={slotContext}
        ownerProps={{ itemId: item.id }}
      />
      {isExpand && expanded ? (
        <div className="ref-session-activity-content" data-activity-content={item.id}>
          <PluginSlotOutlet
            slotId="conversation.session.panel.activity.item.content"
            entryKey={activityId}
            context={slotContext}
            ownerProps={{ itemId: item.id }}
          />
        </div>
      ) : null}
    </li>
  );
}
