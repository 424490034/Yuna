/**
 * 会话分支树浮层：lane/fork 图渲染、键盘导航、Alt+B 切换列表视图与按项回退。
 */
import type { TFunction } from '../../../i18n';
import type { SessionGraphLayout } from '../../../utils/sessionGraphLayout';
import { SessionGraphRow as GraphRowView } from './SessionGraphRow';
import { useSessionGraphNavigation } from './useSessionGraphNavigation';

/** 浮层参数 */
export interface SessionGraphPanelProps {
  /** 布局结果 */
  layout: SessionGraphLayout;
  /** 打开时定位的消息 id */
  startMessageId?: string;
  /** 翻译函数 */
  t: TFunction;
  /** 落库中 */
  busy?: boolean;
  /** 分支图读取中 */
  loading?: boolean;
  /** 确认回退（index 为当前展示消息下标，非当前分支为 -1） */
  onConfirm: (index: number, messageId: string) => void;
  /** 取消 */
  onCancel: () => void;
}

/** 会话分支树浮层 */
export function SessionGraphPanel({
  layout,
  startMessageId,
  t,
  busy = false,
  loading = false,
  onConfirm,
  onCancel,
}: SessionGraphPanelProps) {
  const navigation = useSessionGraphNavigation({
    layout,
    startMessageId,
    busy,
    onConfirm,
    onCancel,
  });
  const viewLabel =
    navigation.view === 'graph'
      ? t('agent.sessionGraph.viewList')
      : t('agent.sessionGraph.viewGraph');
  return (
    <div className="ref-rewind-overlay" role="presentation" onMouseDown={onCancel}>
      <div
        className="ref-rewind-panel ref-session-graph-panel"
        role="dialog"
        aria-modal="true"
        aria-label={t('agent.sessionGraph.title')}
        tabIndex={-1}
        data-view={navigation.view}
        onMouseDown={(event) => event.stopPropagation()}
        onKeyDown={navigation.handleKeyDown}
        ref={(node) => {
          navigation.panelRef.current = node;
          node?.focus();
        }}
      >
        <div className="ref-rewind-header">
          <div className="ref-session-graph-heading">
            <span className="ref-rewind-title">{t('agent.sessionGraph.title')}</span>
            <span className="ref-session-graph-total">
              {loading
                ? t('agent.sessionGraph.loading')
                : t('agent.sessionGraph.totalBranches', { count: navigation.totalBranches })}
            </span>
          </div>
          <div className="ref-session-graph-header-actions">
            <button
              type="button"
              className="ref-session-graph-toggle"
              title={viewLabel}
              aria-label={viewLabel}
              onClick={navigation.toggleView}
            >
              {navigation.view === 'graph'
                ? t('agent.sessionGraph.listShort')
                : t('agent.sessionGraph.graphShort')}
            </button>
            <button
              type="button"
              className="ref-rewind-close"
              aria-label={t('agent.rewind.cancel')}
              onClick={onCancel}
            >
              ×
            </button>
          </div>
        </div>
        <div className="ref-rewind-list ref-session-graph-body" role="listbox" aria-label={t('agent.sessionGraph.title')}>
          {navigation.visibleRows.length === 0 ? (
            <div className="ref-rewind-empty">{t('agent.sessionGraph.empty')}</div>
          ) : (
            navigation.visibleRows.map((row) => (
              <GraphRowView
                key={row.id}
                row={row}
                selected={row.id === navigation.effectiveId}
                laneWindow={navigation.laneWindow}
                t={t}
                onSelect={navigation.handleSelect}
                onConfirm={navigation.handleRowConfirm}
              />
            ))
          )}
        </div>
        <div className="ref-rewind-footer">
          <span className="ref-rewind-hint">{t('agent.sessionGraph.hint')}</span>
          <div className="ref-rewind-actions">
            <button type="button" className="ref-rewind-cancel" onClick={onCancel}>
              {t('agent.rewind.cancel')}
            </button>
            <button
              type="button"
              className="ref-rewind-confirm"
              disabled={navigation.confirmDisabled}
              onClick={navigation.handleConfirmClick}
            >
              {busy ? t('agent.rewind.confirming') : t('agent.rewind.confirm')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
