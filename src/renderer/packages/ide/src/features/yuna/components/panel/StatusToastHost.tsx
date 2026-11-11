/**
 * 状态提示宿主：订阅轻量提示数据源并统一渲染，供回退撤销等模块复用。
 */
import { useEffect, useState } from 'react';
import {
  dismissStatusToast,
  getStatusToasts,
  subscribeStatusToasts,
  type StatusToastItem,
} from '../../utils/statusToastStore';

/** 状态提示宿主 */
export function StatusToastHost() {
  // info 当前提示列表：由轻量数据源推送
  const [items, setItems] = useState<readonly StatusToastItem[]>(getStatusToasts);

  useEffect(() => {
    const unsubscribe = subscribeStatusToasts(setItems);
    return unsubscribe;
  }, []);

  if (items.length === 0) {
    return null;
  }

  return (
    <div className="ref-status-toast-host" aria-live="polite">
      {items.map((item) => (
        <div key={item.id} className="ref-status-toast" role="status">
          <span className="ref-status-toast__text">{item.message}</span>
          {item.action ? (
            <button
              type="button"
              className="ref-status-toast__action"
              onClick={() => {
                dismissStatusToast(item.id);
                item.action?.run();
              }}
            >
              {item.action.label}
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}
