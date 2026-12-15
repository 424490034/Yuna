/**
 * dshPrimitivesSwitch — 双态开关原语（渲染层宿主等价实现）。
 *
 * 与官方一致：完全受控、`label` 必填（保证可访问名）、外观只依据 aria-checked，
 * 视觉状态永远不会与读屏状态不一致；轨道 / 滑块为胶囊与圆形。
 * 颜色走 `--dsw-*` 别名层（映射到 `--void-*` 令牌），明暗主题自动跟随。
 */
import type { ReactElement } from 'react';
import styled from 'styled-components';

/** 开关按钮（轨道） */
const SwitchTrack = styled.button`
  box-sizing: border-box;
  position: relative;
  flex: 0 0 auto;
  width: 36px;
  height: 20px;
  padding: 2px;
  border: 0;
  border-radius: var(--void-pill);
  background: var(--dsw-alias-border-l3);
  cursor: pointer;
  &[aria-checked='true'] {
    background: var(--dsw-alias-brand-primary);
  }
  &:disabled {
    cursor: default;
    opacity: 0.5;
  }
  &:focus-visible {
    outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
    outline-offset: 2px;
  }
`;

/** 滑块（圆形拇指） */
const SwitchThumb = styled.span`
  display: block;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--dsw-alias-label-primary-foreground);
  transition: transform 120ms ease;
  ${SwitchTrack}[aria-checked='false'] & {
    background: var(--dsw-alias-switch-thumb);
  }
  ${SwitchTrack}[aria-checked='true'] & {
    transform: translateX(16px);
  }
  @media (prefers-reduced-motion: reduce) {
    transition: none;
  }
`;

/** 开关 props（官方属性面） */
export interface DshSwitchProps {
  /** 当前状态（完全受控） */
  checked: boolean;
  /** 请求切换回调（参数为点击后期望状态） */
  onChange: (next: boolean) => void;
  /** 本地化可访问名（由渲染点提供） */
  label: string;
  /** 是否拒绝输入（写入进行中也由调用方置位） */
  disabled?: boolean;
  /** 本地化悬停文案（通常说明锁定原因） */
  title?: string;
  /** 布局类名 */
  className?: string;
  /** 挂载时是否自动聚焦 */
  autoFocus?: boolean;
  /** 描述该控件的元素 id */
  describedBy?: string;
}

/**
 * 渲染一个开关
 *
 * @param props 受控状态、切换回调与可访问名
 * @returns 开关按钮
 */
export const DshSwitch = (props: DshSwitchProps): ReactElement => {
  const { checked, onChange, label, disabled = false, title, className, autoFocus, describedBy } = props;
  return (
    <SwitchTrack
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-describedby={describedBy}
      title={title}
      disabled={disabled}
      autoFocus={autoFocus}
      className={className}
      onClick={() => {
        onChange(!checked);
      }}
    >
      <SwitchThumb />
    </SwitchTrack>
  );
};
