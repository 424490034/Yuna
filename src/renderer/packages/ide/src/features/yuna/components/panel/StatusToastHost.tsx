/**
 * 状态提示宿主：订阅轻量提示数据源并统一渲染，供回退撤销等模块复用。
 * 支持 info/success/warning/error 语气与图标，动作按钮保持 accent 并做单次触发节流。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ComponentType } from 'react';
import { defaultT, useI18nOptional } from '../../i18n';
import { IconCheckCircle, IconErrorCircle, IconInfo, IconWarning } from '../../common/icons';
import {
  dismissStatusToast,
  getStatusToasts,
  subscribeStatusToasts,
  type StatusToastItem,
  type StatusToastTone,
} from '../../utils/statusToastStore';

/** 语气对应图标 */
const TONE_ICONS: Record<StatusToastTone, ComponentType<{ className?: string }>> = {
  info: IconInfo,
  success: IconCheckCircle,
  warning: IconWarning,
  error: IconErrorCircle,
};

/** 语气对应文案 key（图标可读标签用） */
const TONE_LABEL_KEYS: Record<StatusToastTone, string> = {
  info: 'statusToast.tone.info',
  success: 'statusToast.tone.success',
  warning: 'statusToast.tone.warning',
  error: 'statusToast.tone.error',
};

/** 状态提示宿主 */
export function StatusToastHost() {
  // info 当前提示列表：由轻量数据源推送
  const [items, setItems] = useState<readonly StatusToastItem[]>(getStatusToasts);
  // info 已触发动作的提示 id，保证同一动作只执行一次
  const firedRef = useRef<Set<string>>(new Set());
  const i18n = useI18nOptional();
  const t = i18n?.t ?? defaultT;

  useEffect(() => {
    const unsubscribe = subscribeStatusToasts(setItems);
    return unsubscribe;
  }, []);

  // info 点击动作：先记录 id 阻断重复触发，再关闭提示并执行回调
  const runAction = useCallback((item: StatusToastItem) => {
    if (!item.action || firedRef.current.has(item.id)) {
      return;
    }
    firedRef.current.add(item.id);
    dismissStatusToast(item.id);
    item.action.run();
  }, []);

  if (items.length === 0) {
    return null;
  }

  return (
    <div className="ref-status-toast-host" aria-live="polite">
      {items.map((item) => {
        const Icon = TONE_ICONS[item.tone];
        const toneLabel = t(TONE_LABEL_KEYS[item.tone]);
        return (
          <div key={item.id} className={`ref-status-toast ref-status-toast--${item.tone}`} role="status">
            <span className="ref-status-toast__icon" role="img" aria-label={toneLabel} title={toneLabel}>
              <Icon />
            </span>
            <span className="ref-status-toast__body">
              <span className="ref-status-toast__text">{item.message}</span>
              {item.sub ? <span className="ref-status-toast__sub">{item.sub}</span> : null}
            </span>
            {item.action ? (
              <button
                type="button"
                className="ref-status-toast__action"
                onClick={() => runAction(item)}
              >
                {item.action.label}
              </button>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
