/**
 * dshPrimitivesToast — 顶部居中提示条原语（渲染层宿主等价实现）。
 *
 * 与官方一致：滑入 → 全不透明保持 → 淡出 → onDone 通知调用方卸载；
 * 定位跟随可选锚点（锚点水平中心），未给锚点时按窗口居中；
 * 提示条本体不拦截点击，只有动作文字可点；`reduced motion` 下只保留淡出。
 *
 * 视觉用宿主 --void-* 令牌（官方在两种主题下都用深色提示面，宿主无对应
 * 反向色令牌，改以卡片面 + 描边 + 阴影保持同等可读性）。
 */
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import styled, { keyframes } from 'styled-components';

import { DshIconCheckCircleOutline } from './dshPrimitivesIconsCua';

/** 默认全不透明保持时长（毫秒） */
const HOLD_MS = 3000;

/** 淡出时长（毫秒，须与样式一致） */
const FADE_MS = 1000;

/** 滑入动画 */
const toastIn = keyframes`
  from { opacity: 0; transform: translate(-50%, -6px); }
  to { opacity: 1; transform: translate(-50%, 0); }
`;

/** 淡出动画（保持指定时长后开始） */
const toastFade = keyframes`
  to { opacity: 0; visibility: hidden; }
`;

/** 提示条容器 */
const ToastSurface = styled.div<{ $left: number | null; $holdMs: number }>`
  position: fixed;
  top: 40px;
  left: ${(p) => (p.$left === null ? '50%' : `${p.$left}px`)};
  z-index: 1100;
  pointer-events: none;
  display: flex;
  align-items: center;
  gap: 10px;
  width: max-content;
  max-width: min(640px, calc(100vw - 48px));
  padding: 12px 16px;
  border: 1px solid var(--void-border-soft);
  border-radius: var(--void-radius-lg);
  background: var(--void-bg-1);
  color: var(--void-fg-0);
  font-size: var(--void-font-size-lg);
  line-height: 22px;
  box-shadow: var(--void-shadow-card);
  transform: translateX(-50%);
  animation:
    ${toastIn} 160ms ease-out,
    ${toastFade} 1000ms ease ${(p) => p.$holdMs}ms forwards;
  @media (prefers-reduced-motion: reduce) {
    animation: ${toastFade} 1000ms ease ${(p) => p.$holdMs}ms forwards;
  }
`;

/** 前置图标位 */
const ToastIcon = styled.span<{ $tone?: 'success' }>`
  display: grid;
  place-items: center;
  flex: none;
  color: ${(p) => (p.$tone === 'success' ? 'var(--void-status-success)' : 'var(--void-status-warning)')};
`;

/** 文本与动作 */
const ToastText = styled.span`
  min-width: 0;
`;

/** 内联动作文字 */
const ToastAction = styled.button`
  display: inline;
  padding: 0;
  border: 0;
  background: none;
  color: var(--void-accent);
  font: inherit;
  cursor: pointer;
  margin-inline: 3px;
  pointer-events: auto;
  &:hover {
    opacity: 0.8;
  }
`;

/** 提示条动作 */
export interface DshToastAction {
  /** 动作文案（本地化） */
  label: string;
  /** 连接词（如「或」） */
  prefix?: string;
  /** 点击回调（由调用方处理业务后卸载） */
  onClick: () => void;
}

/** 提示条 props（官方属性面） */
export interface DshToastProps {
  /** 已解析的提示文案 */
  text: string;
  /** 可选前置图标（tone=success 时由组件自带图标） */
  icon?: ReactNode;
  /** 语义色调 */
  tone?: 'success';
  /** 水平中心跟随的锚点元素（缺省按窗口居中） */
  anchor?: HTMLElement | null;
  /** 全不透明保持时长（毫秒） */
  holdMs?: number;
  /** 内联动作（连接词 + 动作文案） */
  actions?: readonly DshToastAction[];
  /** 淡出完成回调（在此卸载提示条） */
  onDone: () => void;
}

/**
 * 渲染顶部提示条
 *
 * @param props 文案、色调、锚点、保持时长、动作与完成回调
 * @returns 浮层提示条
 */
export const DshToast = (props: DshToastProps): ReactElement => {
  const { text, icon, tone, anchor, holdMs = HOLD_MS, actions, onDone } = props;
  const latestOnDone = useRef(onDone);
  useLayoutEffect(() => {
    latestOnDone.current = onDone;
  }, [onDone]);
  useEffect(() => {
    const timer = setTimeout(() => {
      latestOnDone.current();
    }, holdMs + FADE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [holdMs]);
  // info 锚点居中：窗口尺寸变化时重新测量（提示条生命周期内布局漂移不纳入范围）
  const [left, setLeft] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (anchor === null || anchor === undefined) {
      return;
    }
    const measure = (): void => {
      const rect = anchor.getBoundingClientRect();
      setLeft(rect.left + rect.width / 2);
    };
    measure();
    window.addEventListener('resize', measure);
    return () => {
      window.removeEventListener('resize', measure);
    };
  }, [anchor]);
  return createPortal(
    <ToastSurface role="alert" $left={left} $holdMs={holdMs}>
      {tone === 'success' ? (
        <ToastIcon $tone="success" aria-hidden="true">
          <DshIconCheckCircleOutline />
        </ToastIcon>
      ) : icon !== undefined ? (
        <ToastIcon aria-hidden="true">{icon}</ToastIcon>
      ) : null}
      <ToastText>
        {text}
        {actions?.map((action) => (
          <Fragment key={action.label}>
            {action.prefix}
            <ToastAction type="button" onClick={action.onClick}>
              {action.label}
            </ToastAction>
          </Fragment>
        ))}
      </ToastText>
    </ToastSurface>,
    document.body,
  );
};
