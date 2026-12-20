/**
 * SessionActivitySection — 会话面板单个活动分区的渲染与交互。
 *
 * 交互：折叠（超过 4 个进行中项且至少隐藏 2 项）、内联展开、停止按钮两次确认、
 * 运行中每秒计时/已结束相对时间周期刷新，以及活动图标 keyed 槽位出口。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { TFunction } from '../../i18n';
import { PluginSlotOutlet } from '../../extensions/PluginSlotOutlet';
import { PluginSlotGroup } from '../../extensions/PluginSlotGroups';
import type { PluginSlotContext } from '../../extensions/pluginSlotsCore';
import { IconChevron } from '../common/icons';
import { SessionActivityItemRow, type ActivityStopState } from './SessionActivityItemRow';
import { foldActivityItems, hasStoppedActivityTime, isActivityActiveStatus, isStoppableActivityItem } from './sessionActivityModel';
import type { SessionActivityItem } from './sessionActivityModel';
import { useSessionActivityNow } from './useSessionPanelActivity';

/** 停止失败提示保留时长 */
const STOP_FAILED_MS = 4000;

/** 已结束条目相对时间刷新间隔 */
const RELATIVE_TICK_MS = 30000;

/** 活动分区属性 */
export interface SessionActivitySectionProps {
  /** 活动 id（keyed 槽位键） */
  activityId: string;
  /** 活动标题 */
  title: string;
  /** 活动条目列表 */
  items: readonly SessionActivityItem[];
  /** 当前会话线程 id */
  threadId: string | null;
  /** 当前工作区根目录 */
  workspaceRoot: string | null;
  /** 翻译函数 */
  t: TFunction;
  /** 关闭浮层回调 */
  dismissOverlay: () => void;
}

/** 停止按钮阶段状态 */
interface StopPhase {
  id: string;
  state: Exclude<ActivityStopState, 'idle'>;
}

/** 渲染一个会话活动分区 */
export function SessionActivitySection({
  activityId,
  title,
  items,
  threadId,
  workspaceRoot,
  t,
  dismissOverlay,
}: SessionActivitySectionProps) {
  const [expandedId, setExpandedId] = useState<string | undefined>(undefined);
  const [foldExpanded, setFoldExpanded] = useState(false);
  const [stopPhase, setStopPhase] = useState<StopPhase | undefined>(undefined);
  const [stopping, setStopping] = useState<ReadonlyMap<string, number>>(() => new Map());
  const stopSeqRef = useRef(0);

  const fold = useMemo(() => foldActivityItems(items, foldExpanded), [items, foldExpanded]);
  const visible = fold.visible;
  const liveTimer = visible.some((item) => item.status === 'running' && typeof item.time === 'number');
  const relativeTimer =
    !liveTimer && visible.some((item) => hasStoppedActivityTime(item.status) && typeof item.time === 'number');
  const now = useSessionActivityNow(liveTimer ? 1000 : relativeTimer ? RELATIVE_TICK_MS : 0);

  useEffect(() => {
    if (stopPhase?.state !== 'failed') {
      return;
    }
    const timer = setTimeout(() => {
      setStopPhase((current) => (current?.state === 'failed' ? undefined : current));
    }, STOP_FAILED_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [stopPhase]);

  useEffect(() => {
    setStopPhase((current) => {
      if (!current) {
        return current;
      }
      const present = items.some(
        (item) => item.id === current.id && isStoppableActivityItem(item),
      );
      return present ? current : undefined;
    });
    setStopping((current) => {
      if (current.size === 0) {
        return current;
      }
      const next = new Map<string, number>();
      for (const [id, token] of current) {
        const active = items.some(
          (item) => item.id === id && isActivityActiveStatus(item.status),
        );
        if (active) {
          next.set(id, token);
        }
      }
      return next.size === current.size ? current : next;
    });
  }, [items]);

  const slotContext = useMemo<PluginSlotContext>(
    () => ({ threadId, workspaceRoot, activeWorkflowId: null, t }),
    [threadId, workspaceRoot, t],
  );

  const dismissStop = useCallback((id: string): void => {
    setStopPhase((current) => (current?.id === id && current.state === 'armed' ? undefined : current));
  }, []);

  const toggleExpand = useCallback((id: string): void => {
    setExpandedId((current) => (current === id ? undefined : id));
  }, []);

  const pressStop = useCallback(
    (id: string, onStop: NonNullable<SessionActivityItem['onStop']>): void => {
      if (stopPhase?.id !== id || stopPhase.state !== 'armed') {
        setStopPhase({ id, state: 'armed' });
        return;
      }
      let outcome: ReturnType<NonNullable<SessionActivityItem['onStop']>>;
      try {
        outcome = onStop();
      } catch {
        setStopPhase({ id, state: 'failed' });
        return;
      }
      if (outcome && typeof (outcome as Promise<unknown>).then === 'function') {
        const token = ++stopSeqRef.current;
        setStopPhase(undefined);
        setStopping((current) => new Map(current).set(id, token));
        const finish = (failed: boolean): void => {
          setStopping((current) => {
            if (current.get(id) !== token) {
              return current;
            }
            const next = new Map(current);
            next.delete(id);
            return next;
          });
          if (failed) {
            setStopPhase((current) => current ?? { id, state: 'failed' });
          }
        };
        void (outcome as Promise<boolean | void>).then(
          (result) => {
            finish(result === false);
          },
          () => {
            finish(true);
          },
        );
        return;
      }
      setStopPhase(outcome === false ? { id, state: 'failed' } : undefined);
    },
    [stopPhase],
  );

  const foldLabel = foldExpanded
    ? t('agent.sessionActivity.fold.less')
    : t('agent.sessionActivity.fold.more');

  return (
    <section className="ref-session-activity-section" aria-label={title} data-session-panel-activities={activityId}>
      <header className="ref-session-activity-section-head">
        <span className="ref-session-activity-section-icon" aria-hidden="true">
          <PluginSlotOutlet
            slotId="conversation.session.panel.activity.icon"
            entryKey={activityId}
            context={slotContext}
          />
        </span>
        <span className="ref-session-activity-section-title">{title}</span>
        <span className="ref-session-activity-badge" aria-label={t('agent.sessionActivity.badge.total', { count: items.length })}>
          {items.length}
        </span>
      </header>
      <PluginSlotGroup
        slotIds={[
          'conversation.session.panel.section',
          'conversation.session.panel.section.actions',
          'conversation.session.panel.environment.row',
          'conversation.session.panel.indicator',
        ]}
        context={slotContext}
      />
      {visible.length > 0 ? (
        <ul className="ref-session-activity-list">
          {visible.map((item) => {
            const isStopping = stopping.has(item.id);
            const phaseState: ActivityStopState =
              stopPhase?.id === item.id ? stopPhase.state : 'idle';
            return (
              <SessionActivityItemRow
                key={item.id}
                activityId={activityId}
                item={item}
                threadId={threadId}
                workspaceRoot={workspaceRoot}
                expanded={expandedId === item.id}
                stopping={isStopping}
                stopState={phaseState}
                now={now}
                t={t}
                onToggleExpand={() => toggleExpand(item.id)}
                onPressStop={() => {
                  if (item.onStop) {
                    pressStop(item.id, item.onStop);
                  }
                }}
                onDisarmStop={() => dismissStop(item.id)}
                dismissOverlay={dismissOverlay}
              />
            );
          })}
        </ul>
      ) : null}
      {fold.foldable ? (
        <div className="ref-session-activity-fold-row">
          <button
            type="button"
            className="ref-session-activity-fold"
            data-activity-fold=""
            aria-expanded={foldExpanded}
            aria-label={t('agent.sessionActivity.fold.name', { label: foldLabel, section: title })}
            onClick={() => setFoldExpanded((current) => !current)}
          >
            <IconChevron className={`ref-session-activity-chevron ${foldExpanded ? 'is-open' : ''}`} />
            <span>{foldLabel}</span>
          </button>
        </div>
      ) : null}
    </section>
  );
}
