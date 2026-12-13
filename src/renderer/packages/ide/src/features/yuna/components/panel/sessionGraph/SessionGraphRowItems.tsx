/**
 * 分支树子项列表：展开 assistant 消息后展示思考/正文/工具调用，并支持按项回退。
 */
import { useCallback } from 'react';
import type { TFunction } from '../../../i18n';
import type { SessionGraphItem } from '../../../utils/sessionGraphItems';
import { buildRowItems } from '../../../utils/sessionGraphItems';
import type { SessionGraphRow as GraphRow } from '../../../utils/sessionGraphLayout';

/** 子项类型 → 标签 key */
const ITEM_KIND_KEY: Record<SessionGraphItem['kind'], string> = {
  thinking: 'agent.sessionGraph.itemThinking',
  text: 'agent.sessionGraph.itemText',
  tool: 'agent.sessionGraph.itemTool',
};

/** 子项列表参数 */
export interface SessionGraphRowItemsProps {
  /** 所属行 */
  row: GraphRow;
  /** 翻译函数 */
  t: TFunction;
  /** 按项回退（回退到所属消息） */
  onRewind: (row: GraphRow) => void;
}

/** 分支树子项列表 */
export function SessionGraphRowItems({ row, t, onRewind }: SessionGraphRowItemsProps) {
  /** 子项列表 */
  const items = buildRowItems(row);
  /** 点击按项回退 */
  const handleRewind = useCallback(() => {
    onRewind(row);
  }, [onRewind, row]);
  return (
    <div className="ref-session-graph-items" role="group" aria-label={t('agent.sessionGraph.items')}>
      {items.map((item) => (
        <div key={item.key} className="ref-session-graph-item" data-kind={item.kind}>
          <span className="ref-session-graph-item__kind">{t(ITEM_KIND_KEY[item.kind])}</span>
          <span className="ref-session-graph-item__text">{item.text}</span>
          {item.rewindable ? (
            <button
              type="button"
              className="ref-session-graph-item__rewind"
              title={t('agent.sessionGraph.rewindItem')}
              aria-label={t('agent.sessionGraph.rewindItem')}
              onClick={(event) => {
                event.stopPropagation();
                handleRewind();
              }}
            >
              ↩
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}
