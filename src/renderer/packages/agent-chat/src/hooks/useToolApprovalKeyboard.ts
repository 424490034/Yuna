// info 审批卡键盘交互 hook：Ctrl/Cmd+Enter 允许、说明草稿内 Enter 拒绝并发送、Esc 拒绝，
// info 并在挂载保护窗口内忽略 Enter 与允许快捷键，防止按键误触。

import { useEffect, useRef, type MutableRefObject } from 'react';
import { isApprovalShortcutArmed } from '../utils/toolApprovalInteraction';
import { isImeComposingEvent } from '../utils/composerImeGuard';

/** 键盘 hook 入参 */
export interface ToolApprovalKeyboardParams {
  /** 是否处于可交互状态（有载荷且未降级） */
  active: boolean;
  /** 键位保护窗口截止时间（毫秒时间戳） */
  armedAtRef: MutableRefObject<number>;
  /** 按钮是否禁用（回写中/降级） */
  actionsDisabled: boolean;
  /** 说明草稿 */
  draft: string;
  /** 会话范围勾选态 */
  sessionScope: boolean;
  /** 允许回调 */
  onAllow: (scope?: 'session') => void;
  /** 拒绝回调 */
  onDeny: () => void;
  /** 拒绝并回传说明回调 */
  onDenyWithMessage?: (message: string) => void | Promise<void>;
  /** 回写门闩包装 */
  runAction: (action: () => void | Promise<void>) => void;
  /** 重置空闲倒计时 */
  resetIdleTimeout: () => void;
}

/** 审批卡键盘交互 */
export function useToolApprovalKeyboard(params: ToolApprovalKeyboardParams): void {
  // info 参数放 ref，effect 只依赖 active 布尔值，避免函数引用抖动重建监听
  const paramsRef = useRef(params);
  paramsRef.current = params;
  const { active } = params;

  useEffect(() => {
    if (!active) {
      return;
    }
    const onKey = (e: KeyboardEvent): void => {
      // info 输入法组合期间 Enter/Esc 属于候选词操作，不触发允许/拒绝
      if (isImeComposingEvent(e)) {
        return;
      }
      const current = paramsRef.current;
      if (current.actionsDisabled) {
        return;
      }
      current.resetIdleTimeout();
      const armed = isApprovalShortcutArmed(current.armedAtRef.current, Date.now());
      const isEnter = e.key === 'Enter';
      if (isEnter && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        if (!armed) {
          return;
        }
        current.runAction(() => current.onAllow(current.sessionScope ? 'session' : undefined));
        return;
      }
      if (isEnter) {
        const message = current.draft.trim();
        if (e.target instanceof HTMLTextAreaElement && message) {
          if (e.shiftKey) {
            return;
          }
          e.preventDefault();
          if (!armed) {
            return;
          }
          const denyWithMessage = current.onDenyWithMessage;
          current.runAction(denyWithMessage ? () => denyWithMessage(message) : current.onDeny);
          return;
        }
        // info 保护窗口内屏蔽回车触发的按钮默认激活，防止误触
        if (!armed) {
          e.preventDefault();
        }
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        current.runAction(current.onDeny);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active]);
}
