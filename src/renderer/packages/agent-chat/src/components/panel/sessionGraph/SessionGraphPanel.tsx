/**
 * 会话分支树浮层：lane/fork 图渲染、键盘导航、Alt+B 切换列表视图、按项回退、
 * 分支并排比较、右侧可点击概览与 assistant 子项展开。
 */
import type { TFunction } from '../../../i18n';
import type { SessionGraphLayout } from '../../../utils/sessionGraphLayout';
import { SessionGraphCompareView } from './SessionGraphCompareView';
import { SessionGraphHeader } from './SessionGraphHeader';
import { SessionGraphOverview } from './SessionGraphOverview';
import { SessionGraphRow as GraphRowView } from './SessionGraphRow';
import { useSessionGraphCompare } from './useSessionGraphCompare';
import { useSessionGraphExpanded } from './useSessionGraphExpanded';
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
  const compare = useSessionGraphCompare({
    rows: layout.rows,
    selectedId: navigation.effectiveId,
  });
  const expanded = useSessionGraphExpanded();
  const viewLabel =
    navigation.view === 'graph'
      ? t('agent.sessionGraph.viewList')
      : t('agent.sessionGraph.viewGraph');
  const totalLabel = loading
    ? t('agent.sessionGraph.loading')
    : t('agent.sessionGraph.totalBranches', { count: navigation.totalBranches });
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
        <SessionGraphHeader
          title={t('agent.sessionGraph.title')}
          totalLabel={totalLabel}
          view={navigation.view}
          viewLabel={viewLabel}
          comparing={compare.comparing}
          canOpenCompare={compare.canOpen}
          t={t}
          onToggleView={navigation.toggleView}
          onOpenCompare={compare.openCompare}
          onCancel={onCancel}
        />
        <div className="ref-session-graph-body">
          {compare.comparing && compare.comparison ? (
            <SessionGraphCompareView
              comparison={compare.comparison}
              t={t}
              onBack={compare.closeCompare}
            />
          ) : (
            <div className="ref-session-graph-workspace">
              <div
                className="ref-session-graph-list"
                role="listbox"
                aria-label={t('agent.sessionGraph.title')}
              >
                {navigation.visibleRows.length === 0 ? (
                  <div className="ref-rewind-empty">{t('agent.sessionGraph.empty')}</div>
                ) : (
                  navigation.visibleRows.map((row) => (
                    <GraphRowView
                      key={row.id}
                      row={row}
                      selected={row.id === navigation.effectiveId}
                      laneWindow={navigation.laneWindow}
                      expanded={expanded.expandedRows.has(row.id)}
                      compareAnchor={compare.anchorId === row.id}
                      t={t}
                      onSelect={navigation.handleSelect}
                      onConfirm={navigation.handleRowConfirm}
                      onToggleExpand={expanded.toggle}
                      onToggleCompare={compare.markAnchor}
                      onRewindItem={navigation.handleRowConfirm}
                    />
                  ))
                )}
              </div>
              {navigation.visibleRows.length > 0 ? (
                <SessionGraphOverview
                  rows={navigation.visibleRows}
                  selectedId={navigation.effectiveId}
                  t={t}
                  onJump={navigation.handleSelect}
                />
              ) : null}
            </div>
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
