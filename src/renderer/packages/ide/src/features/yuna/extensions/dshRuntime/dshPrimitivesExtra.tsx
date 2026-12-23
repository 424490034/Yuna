/**
 * dshPrimitivesExtra — 宿主补齐的 DSH primitives 组件（渲染层）。
 *
 * 覆盖已安装官方客户端 bundle 实际消费、此前由诊断占位降级为空渲染的组件：
 * Checkbox、Input、Tag、StateDot、MenuItemButton。视觉使用宿主主题令牌，行为面保持一致。
 */
import {
  Fragment, forwardRef, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState,
  type ButtonHTMLAttributes, type ComponentPropsWithoutRef, type DragEvent, type InputHTMLAttributes, type KeyboardEvent, type ReactElement,
  type ReactNode, type RefObject,
} from 'react';
import styled from 'styled-components';

import { DshIconCheckOutlineRegular } from './dshPrimitivesIconsArtwork';
import { useOngoingLoaderClock } from '@deepseek-ai/dsh-client-ui-primitives/src/client/useOngoingLoaderClock.ts';
import { useDomColorScheme } from '../../../../../../agent-chat/src/utils/useDomColorScheme';
import {
  advanceMarkdownBlocks,
  createMarkdownBlocksState,
  getMarkdownBlocks,
  resolveMarkdownFrame,
  type MarkdownBlocksState,
} from '../../../../../../agent-chat/src/utils/markdownBlockCache';

/** 复选框外层 label（可访问名与布局） */
const CheckboxLabel = styled.label`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  color: var(--void-fg-2);
  font-size: 12px;
`;

/** 复选框控件容器（16px 方框） */
const CheckboxControl = styled.span`
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  flex: 0 0 auto;
  border: 1px solid var(--void-border-soft);
  border-radius: 4px;
  background: var(--void-bg-1);
  color: var(--void-accent-fg, var(--void-bg-1));
  &[data-checked='true'] {
    border-color: var(--void-accent);
    background: var(--void-accent);
  }
  &[data-disabled='true'] {
    opacity: 0.5;
  }
`;

/** 原生 checkbox 输入（视觉隐藏，保留键盘与表单语义） */
const CheckboxInput = styled.input`
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  opacity: 0;
  cursor: pointer;
  &:disabled {
    cursor: default;
  }
`;

/** 勾选图形 */
const CheckboxMark = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  opacity: 0;
`;

/** 半选横线 */
const CheckboxDash = styled.span`
  position: absolute;
  width: 8px;
  height: 2px;
  border-radius: 1px;
  background: currentColor;
  pointer-events: none;
  opacity: 0;
`;

/** 复选框 props（官方属性面） */
export interface DshCheckboxProps {
  /** 当前选中状态（受控） */
  checked: boolean;
  /** 请求切换回调（参数为期望的新状态） */
  onChange: (next: boolean) => void;
  /** 可见且可访问的文案 */
  label: string;
  /** 是否禁用 */
  disabled?: boolean;
  /** 悬停文案 */
  title?: string;
  /** 布局类名 */
  className?: string;
  /** 作为所属 Modal 的初始焦点候选 */
  modalAutofocus?: boolean;
  /** 半选（组开关部分选中） */
  indeterminate?: boolean;
}

/**
 * 渲染一个受控复选框
 *
 * @param props 选中状态、切换回调与文案
 * @returns 带原生语义的复选框
 */
export const DshCheckbox = (props: DshCheckboxProps): ReactElement => {
  const {
    checked, onChange, label, disabled = false, title, className,
    modalAutofocus = false, indeterminate = false,
  } = props;
  return (
    <CheckboxLabel className={className} title={title} data-disabled={disabled ? 'true' : 'false'}>
      <CheckboxControl
        data-checked={checked ? 'true' : 'false'}
        data-indeterminate={indeterminate ? 'true' : 'false'}
        data-disabled={disabled ? 'true' : 'false'}
      >
        <CheckboxInput
          type="checkbox"
          checked={checked}
          disabled={disabled}
          ref={(element) => {
            if (element !== null) element.indeterminate = indeterminate;
          }}
          data-modal-autofocus={modalAutofocus || undefined}
          onChange={(event) => {
            onChange(event.target.checked);
          }}
        />
        <CheckboxMark aria-hidden="true" data-visible={checked && !indeterminate ? 'true' : 'false'}>
          <DshIconCheckOutlineRegular size={12} />
        </CheckboxMark>
        <CheckboxDash aria-hidden="true" data-visible={indeterminate ? 'true' : 'false'} />
      </CheckboxControl>
      <span>{label}</span>
    </CheckboxLabel>
  );
};

/** 输入框外壳（含可选前置图标） */
const InputWrap = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  padding: 4px 8px;
  border: 1px solid var(--void-border-soft);
  border-radius: var(--void-radius-2, 6px);
  background: var(--void-bg-1);
  color: var(--void-fg-2);
  &:focus-within {
    border-color: var(--void-accent);
  }
`;

/** 前置图标位 */
const InputIcon = styled.span`
  display: inline-flex;
  align-items: center;
  flex: 0 0 auto;
  color: var(--void-fg-3);
`;

/** 原生输入控件（无边框，透传属性） */
const InputField = styled.input`
  flex: 1 1 auto;
  min-width: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: inherit;
  font-size: 12px;
  line-height: 18px;
  &::placeholder {
    color: var(--void-fg-3);
  }
`;

/** 输入框 props（官方属性面） */
export type DshInputProps = InputHTMLAttributes<HTMLInputElement> & {
  /** 可选前置图标 */
  icon?: ReactNode;
  /** 布局类名 */
  className?: string;
};

/**
 * 渲染一个单行文本输入框
 *
 * @param props 原生输入属性与可选前置图标
 * @param ref 原生 input 引用
 * @returns 含可选图标的输入框
 */
export const DshInput = forwardRef<HTMLInputElement, DshInputProps>(function DshInput({ icon, className, ...rest }, ref) {
  return (
    <InputWrap className={className}>
      {icon != null && <InputIcon>{icon}</InputIcon>}
      <InputField ref={ref} {...rest} />
    </InputWrap>
  );
});

/** 标签色调（官方 TagTone 全集） */
export type DshTagTone = 'outline' | 'solid' | 'neutral' | 'quiet' | 'success' | 'info' | 'warning' | 'danger';

/** 只读胶囊标签 */
const TagBadge = styled.span`
  display: inline-flex;
  align-items: center;
  box-sizing: border-box;
  max-width: 100%;
  padding: 1px 6px;
  border-radius: var(--void-pill, 999px);
  font-size: 11px;
  line-height: 16px;
  white-space: nowrap;
  &[data-tone='outline'] {
    border: 1px solid var(--void-border-soft);
    color: var(--void-fg-3);
  }
  &[data-tone='solid'] {
    background: var(--void-fg-2);
    color: var(--void-bg-1);
  }
  &[data-tone='neutral'] {
    background: var(--void-bg-2);
    color: var(--void-fg-2);
  }
  &[data-tone='quiet'] {
    color: var(--void-fg-3);
  }
  &[data-tone='success'] {
    background: color-mix(in srgb, var(--void-success, var(--void-accent)) 14%, transparent);
    color: var(--void-success, var(--void-accent));
  }
  &[data-tone='info'] {
    background: color-mix(in srgb, var(--void-accent) 14%, transparent);
    color: var(--void-accent);
  }
  &[data-tone='warning'] {
    background: color-mix(in srgb, var(--void-warning, var(--void-accent)) 14%, transparent);
    color: var(--void-warning, var(--void-accent));
  }
  &[data-tone='danger'] {
    background: color-mix(in srgb, var(--void-danger, var(--void-accent)) 14%, transparent);
    color: var(--void-danger, var(--void-accent));
  }
`;

/** 标签 props（官方属性面） */
export interface DshTagProps {
  /** 色调（缺省 outline） */
  tone?: DshTagTone;
  /** 布局类名 */
  className?: string;
  /** 标签文案 */
  children?: ReactNode;
}

/**
 * 渲染一个只读标签
 *
 * @param props 色调、类名与文案
 * @returns 标签元素
 */
export const DshTag = ({ tone = 'outline', className, children }: DshTagProps): ReactElement => (
  <TagBadge className={className} data-tone={tone}>{children}</TagBadge>
);

/** 可点击胶囊筛选按钮（官方 Pill：active 表达选中态）。 */
const PillButton = styled.button<{ $active: boolean }>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  min-height: 28px;
  padding: 4px 11px;
  border: 1px solid var(--void-border-soft);
  border-radius: 999px;
  background: var(--void-bg-1);
  color: var(--void-fg-2);
  font: inherit;
  font-size: 12px;
  line-height: 18px;
  cursor: pointer;
  transition: border-color 120ms ease, background-color 120ms ease, color 120ms ease;

  &:hover {
    border-color: var(--void-accent);
    color: var(--void-fg-1);
  }

  &:focus-visible {
    outline: 2px solid color-mix(in srgb, var(--void-accent) 45%, transparent);
    outline-offset: 1px;
  }

  &[data-active='true'] {
    border-color: color-mix(in srgb, var(--void-accent) 55%, var(--void-border-soft));
    background: color-mix(in srgb, var(--void-accent) 12%, var(--void-bg-1));
    color: var(--void-accent);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;

/** 胶囊按钮 props（保留原生 button 属性与 data-chip 等透传）。 */
export interface DshPillProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  /** 是否处于激活筛选态 */
  active?: boolean;
  /** 按钮内容 */
  children?: ReactNode;
}

/** 渲染官方 Pill 筛选按钮。 */
export const DshPill = ({ active = false, type, ...props }: DshPillProps): ReactElement => (
  <PillButton {...props} type={type ?? 'button'} data-active={active ? 'true' : 'false'} $active={active} />
);

/** 状态点语义（官方 StateDotState 全集） */
export type DshStateDotState = 'done' | 'warning' | 'ongoing' | 'error' | 'idle';

/** 状态点/步骤标记容器 */
const StateDotEl = styled.span<{ $size: number }>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  box-sizing: border-box;
  width: ${(props) => props.$size}px;
  height: ${(props) => props.$size}px;
  border-radius: 50%;
  &[data-state='done'] {
    background: var(--void-success, var(--void-accent));
    color: var(--void-bg-1);
  }
  &[data-state='warning'] {
    background: var(--void-warning, var(--void-accent));
  }
  &[data-state='error'] {
    background: var(--void-danger, var(--void-accent));
  }
  &[data-state='idle'] {
    background: var(--void-border-soft);
  }
  &[data-appearance='step'] {
    background: transparent;
    border: 1.5px solid var(--void-border-soft);
    color: var(--void-accent);
  }
  &[data-appearance='step'][data-state='done'] {
    border-color: var(--void-success, var(--void-accent));
  }
`;

/** 进行中旋转环 */
const StateSpinner = styled.span<{ $size: number }>`
  display: inline-block;
  box-sizing: border-box;
  flex: 0 0 auto;
  width: ${(props) => props.$size}px;
  height: ${(props) => props.$size}px;
  border-radius: 50%;
  border: calc(${(props) => props.$size}px / 8) solid var(--void-border-soft);
  border-top-color: var(--void-accent);
  animation: dsh-state-dot-spin 1.5s linear infinite;
  animation-delay: var(--dsh-state-dot-phase, 0ms);
  @keyframes dsh-state-dot-spin {
    to { transform: rotate(360deg); }
  }
  @media (prefers-reduced-motion: reduce) {
    animation: none;
  }
`;

/** 状态点 props（官方属性面） */
export interface DshStateDotProps {
  /** 状态语义 */
  state: DshStateDotState;
  /** 外径（px；缺省 ongoing 14、其余 10） */
  size?: number;
  /** 布局类名 */
  className?: string;
  /** 紧凑圆点或步骤标记 */
  appearance?: 'dot' | 'step';
}

/** 共享 CSS 时钟驱动的进行中旋转环 */
function DshOngoingStateSpinner(props: { size: number; className?: string }): ReactElement {
  /** 旋转环元素引用，由共享动画时钟写入相位 */
  const spinnerRef = useRef<HTMLSpanElement>(null);
  useOngoingLoaderClock(spinnerRef);
  return <StateSpinner ref={spinnerRef} className={props.className} $size={props.size} aria-hidden="true" />;
}

/**
 * 渲染一个状态点
 *
 * @param props 状态语义、尺寸与外观
 * @returns 状态点元素（aria-hidden，需配文字说明）
 */
export const DshStateDot = ({ state, size, className, appearance = 'dot' }: DshStateDotProps): ReactElement => {
  const edge = size ?? (state === 'ongoing' ? 14 : 10);
  if (state === 'ongoing') return <DshOngoingStateSpinner className={className} size={edge} />;
  return (
    <StateDotEl className={className} data-state={state} data-appearance={appearance} $size={edge} aria-hidden="true">
      {appearance === 'step' && state === 'done' && <DshIconCheckOutlineRegular size={Math.max(edge - 2, 6)} />}
    </StateDotEl>
  );
};

/** 菜单行按钮 */
const MenuRowButton = styled.button`
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  box-sizing: border-box;
  padding: 6px 10px;
  border: 0;
  border-radius: var(--void-radius-2, 6px);
  background: transparent;
  color: var(--void-fg-1);
  font-size: 12px;
  line-height: 18px;
  text-align: left;
  cursor: pointer;
  &[data-current='true'] {
    background: var(--void-bg-2);
  }
  &:hover:not(:disabled) {
    background: var(--void-bg-2);
  }
  &[data-danger='true'] {
    color: var(--void-danger, var(--void-accent));
  }
  &:disabled {
    color: var(--void-fg-3);
    cursor: default;
  }
  &[data-separator='true'] {
    margin-top: 6px;
    position: relative;
  }
  &[data-separator='true']::before {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    top: -4px;
    height: 1px;
    background: var(--void-border-soft);
  }
`;

/** 菜单行前置图标位 */
const MenuRowIcon = styled.span`
  display: inline-flex;
  align-items: center;
  flex: 0 0 auto;
  color: inherit;
`;

/** 菜单行文字 */
const MenuRowLabel = styled.span`
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 菜单行快捷键 */
const MenuRowShortcut = styled.span`
  flex: 0 0 auto;
  color: var(--void-fg-3);
  font-size: 11px;
`;

/** 菜单行按钮 props（官方属性面） */
export interface DshMenuItemButtonProps {
  /** 可见行文案 */
  children?: ReactNode;
  /** 生效的快捷键（keys + 可访问组合） */
  shortcut?: { keys: readonly string[]; aria?: string };
  /** 前置图标 */
  icon?: ReactNode;
  /** 是否标识当前页/视图 */
  current?: boolean;
  /** 是否不可激活 */
  disabled?: boolean;
  /** 禁用原因（悬停提示） */
  disabledReason?: string;
  /** 破坏性行 */
  danger?: boolean;
  /** 行前分隔线 */
  separatorBefore?: boolean;
  /** 行激活回调 */
  onSelect: () => void;
}

/**
 * 渲染一个菜单行按钮
 *
 * @param props 行内容、状态与激活回调
 * @returns role=menuitem 的按钮
 */
export const DshMenuItemButton = (props: DshMenuItemButtonProps): ReactElement => {
  const { children, shortcut, icon, current, disabled, disabledReason, danger, separatorBefore, onSelect } = props;
  return (
    <MenuRowButton
      type="button"
      role="menuitem"
      disabled={disabled}
      title={disabled ? disabledReason : undefined}
      data-current={current ? 'true' : 'false'}
      data-danger={danger ? 'true' : 'false'}
      data-separator={separatorBefore ? 'true' : 'false'}
      onClick={() => {
        if (!disabled) onSelect();
      }}
    >
      {icon != null && <MenuRowIcon aria-hidden="true">{icon}</MenuRowIcon>}
      <MenuRowLabel>{children}</MenuRowLabel>
      {shortcut !== undefined && <MenuRowShortcut aria-label={shortcut.aria}>{shortcut.keys.join('+')}</MenuRowShortcut>}
    </MenuRowButton>
  );
};

/** 分段页签项（官方 SegmentedTab 属性面） */
export interface DshSegmentedTab<Value extends string = string> {
  /** 页签值 */
  value: Value;
  /** 页签文案 */
  label: ReactNode;
  /** 页签按钮 id */
  id: string;
  /** 关联面板 id */
  panelId: string;
}

/** 分段页签容器（等宽网格） */
const SegmentedTabsWrap = styled.div<{ $count: number }>`
  display: grid;
  grid-template-columns: repeat(${(props) => props.$count}, minmax(0, 1fr));
  gap: 2px;
  padding: 2px;
  border-radius: var(--void-radius-2, 6px);
  background: var(--void-bg-1);
  border: 1px solid var(--void-border-soft);
`;

/** 单个分段页签按钮 */
const SegmentedTabButton = styled.button<{ $size: 'sm' | 'md' }>`
  height: ${(props) => (props.$size === 'sm' ? '26px' : '30px')};
  border: 0;
  border-radius: var(--void-radius-2, 6px);
  background: transparent;
  color: var(--void-fg-3);
  font-size: 12px;
  line-height: 18px;
  cursor: pointer;
  &[aria-selected='true'] {
    background: var(--void-bg-2);
    color: var(--void-fg-1);
    font-weight: 500;
  }
  &:focus-visible {
    outline: 2px solid var(--void-accent);
    outline-offset: 1px;
  }
`;

/** 分段页签 props（官方属性面） */
export interface DshSegmentedTabsProps<Value extends string = string> {
  /** 非空有序页签清单 */
  items: readonly [DshSegmentedTab<Value>, ...DshSegmentedTab<Value>[]];
  /** 当前选中值 */
  value: Value;
  /** 选择变更回调 */
  onChange: (value: Value) => void;
  /** 页签列表可访问名 */
  label: string;
  /** 布局类名 */
  className?: string;
  /** 尺寸（sm / md） */
  size?: 'sm' | 'md';
}

/**
 * 渲染等宽受控分段页签
 *
 * @param props 页签、选中值、变更回调与可访问名
 * @returns 页签列表（不含面板）
 */
export function DshSegmentedTabs<Value extends string = string>(props: DshSegmentedTabsProps<Value>): ReactElement {
  const { items, value, onChange, label, className, size = 'md' } = props;

  /** 键盘切换：左右/Home/End 计算目标并聚焦与回调 */
  const onKeyDown = useCallback((event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    /** 目标索引 */
    let next: number;
    switch (event.key) {
      case 'ArrowLeft': next = (index + items.length - 1) % items.length; break;
      case 'ArrowRight': next = (index + 1) % items.length; break;
      case 'Home': next = 0; break;
      case 'End': next = items.length - 1; break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
    /** 页签列表容器 */
    const tablist = event.currentTarget.parentElement;
    /** 目标页签 */
    const nextItem = items[next];
    if (tablist === null || nextItem === undefined) return;
    tablist.querySelectorAll<HTMLButtonElement>('[role="tab"]').item(next).focus();
    onChange(nextItem.value);
  }, [items, onChange]);

  return (
    <SegmentedTabsWrap role="tablist" aria-label={label} className={className} $count={items.length}>
      {items.map((item, index) => (
        <SegmentedTabButton
          key={item.value}
          id={item.id}
          type="button"
          role="tab"
          $size={size}
          aria-selected={value === item.value}
          aria-controls={item.panelId}
          tabIndex={value === item.value ? 0 : -1}
          onClick={() => {
            onChange(item.value);
          }}
          onKeyDown={(event) => {
            onKeyDown(event, index);
          }}
        >
          {item.label}
        </SegmentedTabButton>
      ))}
    </SegmentedTabsWrap>
  );
}

/**
 * 点击弹层外部时关闭（官方 useDismissOnOutsidePointer 等价）
 *
 * @param root 包含触发器的根元素
 * @param open 弹层是否显示；false 时不监听
 * @param setOpen 外部 pointerdown 时以 false 调用
 * @param portal 通过 portal 渲染到 body 的弹层（也算内部）
 */
export function useDismissOnOutsidePointer(
  root: RefObject<HTMLElement | null>,
  open: boolean,
  setOpen: (open: boolean) => void,
  portal?: RefObject<HTMLElement | null>,
): void {
  useEffect(() => {
    if (!open) return;
    /** 外部按下：不在根节点也不在 portal 内时关闭 */
    const closeOutside = (event: PointerEvent): void => {
      if (
        event.target instanceof Node
        && root.current?.contains(event.target) !== true
        && portal?.current?.contains(event.target) !== true
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
    };
  }, [root, open, setOpen, portal]);
}

/** 模态层记录（文档 → 层级栈） */
interface DshModalLayerRecord {
  readonly element: HTMLElement;
  readonly close: () => void;
}

/** 各文档的模态层栈 */
const dshModalLayers = new WeakMap<Document, DshModalLayerRecord[]>();

/** 可聚焦元素选择器 */
const DSH_FOCUSABLE = 'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), a[href], [tabindex="0"]';

/** 前景模态元素选择器 */
const DSH_MODAL_SELECTOR = '[role="dialog"][aria-modal="true"], [data-menu-popup], [role="menu"]';

/**
 * 请求关闭前景模态（官方 closeTopModal 等价）
 *
 * @param doc 所属文档
 */
export function closeTopModal(doc: Document): void {
  /** 当前文档模态栈 */
  const stack = dshModalLayers.get(doc);
  /** 栈顶模态层 */
  const top = stack?.[stack.length - 1];
  if (top === undefined) return;
  /** 文档序最靠后的模态元素 */
  const foreground = [...doc.querySelectorAll(DSH_MODAL_SELECTOR)].at(-1);
  if (foreground === top.element) top.close();
}

/**
 * 给最上层模态专属的 Escape 与 Tab 焦点循环，并恢复进入前焦点（官方 useModalLayer 等价）
 *
 * @param dialog 模态元素引用
 * @param open 是否激活
 * @param onClose 栈顶 Escape 或关闭动作回调
 */
export function useModalLayer(dialog: RefObject<HTMLElement | null>, open: boolean, onClose: () => void): void {
  /** 最新关闭回调（避免重绑监听） */
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  /** 待恢复焦点的目标（下一次 effect 创建时补一次，避开 React 的焦点还原） */
  const pendingRestore = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    /** 待恢复目标（若有） */
    const target = pendingRestore.current;
    pendingRestore.current = null;
    /** 模态元素 */
    const element = dialog.current;
    if (!open) {
      // info React 在 mutation 后会把焦点还原到提交前的元素；此时再恢复一次进入模态前的焦点
      if (target !== null && target.isConnected && element?.contains(element.ownerDocument.activeElement)) {
        target.focus();
      }
      return;
    }
    if (element === null) return;
    /** 所属文档 */
    const doc = element.ownerDocument;
    /** 文档模态栈 */
    const stack = dshModalLayers.get(doc) ?? [];
    dshModalLayers.set(doc, stack);
    /** 本层层记录 */
    const layer: DshModalLayerRecord = { element, close: () => closeRef.current() };
    stack.push(layer);
    /** 进入模态前的焦点元素 */
    const previous = doc.activeElement instanceof HTMLElement ? doc.activeElement : null;
    /** 初始焦点元素 */
    const initial = element.querySelector<HTMLElement>('[data-modal-autofocus]')
      ?? element.querySelector<HTMLElement>(DSH_FOCUSABLE) ?? element;
    if (!element.contains(doc.activeElement)) initial.focus();

    /** 键盘处理：栈顶模态才拥有 Escape 与 Tab */
    const keydown = (event: globalThis.KeyboardEvent): void => {
      if (stack[stack.length - 1] !== layer || event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return;
      if (event.key === 'Escape' && !event.shiftKey) {
        event.preventDefault();
        if (!event.repeat) closeRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      /** 模态内可聚焦元素 */
      const items = [...element.querySelectorAll<HTMLElement>(DSH_FOCUSABLE)]
        .filter((item) => item.closest('[inert], [hidden]') === null);
      /** 首尾可聚焦元素 */
      const first = items[0] ?? element;
      const last = items[items.length - 1] ?? element;
      const active = doc.activeElement;
      const atEdge = event.shiftKey ? active === first : active === last;
      if (active === element || !element.contains(active) || atEdge) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    doc.addEventListener('keydown', keydown);
    return () => {
      doc.removeEventListener('keydown', keydown);
      /** 本层是否处于栈顶 */
      const wasTop = stack[stack.length - 1] === layer;
      const index = stack.indexOf(layer);
      if (index >= 0) stack.splice(index, 1);
      if (stack.length === 0) dshModalLayers.delete(doc);
      if (wasTop) {
        /** 恢复目标：进入前的焦点，或下一层模态元素 */
        const restore = previous !== null && previous.isConnected ? previous : stack[stack.length - 1]?.element;
        if (restore !== undefined) {
          pendingRestore.current = restore;
          restore.focus();
        }
      }
    };
  }, [dialog, open]);
}

/** 插件插画通用 props（36×36 画布，缺省 36） */
export interface DshPluginArtworkProps {
  /** 插画边长（px，缺省 36） */
  size?: number;
  /** 布局类名 */
  className?: string;
}

/** 终端插件插画（浅蓝提示符） */
export const DshPluginArtworkTerminal = ({ size = 36, className }: DshPluginArtworkProps): ReactElement => (
  <svg width={size} height={size} className={className} viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M10 11L16.606 17.606C16.6841 17.6841 16.6841 17.8107 16.606 17.8888L10 24.4948" stroke="var(--void-accent)" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M20.1211 24.4946H26.8685" stroke="var(--void-accent)" strokeWidth="3.5" strokeLinecap="round" />
  </svg>
);

/** 代理循环插件插画（四叶环绕中心） */
export const DshPluginArtworkLoop = ({ size = 36, className }: DshPluginArtworkProps): ReactElement => (
  <svg width={size} height={size} className={className} viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M18.0486 28.4901C12.0858 28.4901 7.25195 23.6562 7.25195 17.6934C13.2148 17.6934 18.0486 22.5272 18.0486 28.4901Z" fill="var(--void-accent)" opacity="0.55" />
    <path d="M18.0486 6.89667C12.0858 6.89667 7.25195 11.7305 7.25195 17.6934C13.2148 17.6934 18.0486 12.8595 18.0486 6.89667Z" fill="var(--void-accent)" opacity="0.75" />
    <path d="M18.0485 28.4901C24.0114 28.4901 28.8452 24.0114 28.8452 17.6934C22.8824 17.6934 18.0485 22.5272 18.0485 28.4901Z" fill="var(--void-accent)" />
    <path d="M18.0485 6.89667C24.0114 6.89667 28.8452 11.7305 28.8452 17.6934C22.8824 17.6934 18.0485 12.8595 18.0485 6.89667Z" fill="var(--void-accent)" opacity="0.85" />
  </svg>
);

/** 子代理插件插画（两个叠放圆角方块） */
export const DshPluginArtworkSubagent = ({ size = 36, className }: DshPluginArtworkProps): ReactElement => (
  <svg width={size} height={size} className={className} viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <rect x="14.9893" y="15.1877" width="12.2365" height="12.2365" rx="2" fill="var(--void-accent)" opacity="0.6" />
    <rect x="8.87109" y="9.0697" width="12.2365" height="12.2365" rx="2" fill="var(--void-accent)" opacity="0.9" />
  </svg>
);

/** 网页搜索插件插画（放大镜与光环） */
export const DshPluginArtworkSearch = ({ size = 36, className }: DshPluginArtworkProps): ReactElement => (
  <svg width={size} height={size} className={className} viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <circle cx="15.7661" cy="16.2159" r="6.2" stroke="var(--void-accent)" strokeWidth="3" />
    <path d="M26.5362 26.9865L22.3813 22.8317" stroke="var(--void-accent)" strokeWidth="3" strokeLinecap="round" />
  </svg>
);

/** 默认插件插画（连接块与节点） */
export const DshPluginArtworkDefault = ({ size = 36, className }: DshPluginArtworkProps): ReactElement => (
  <svg width={size} height={size} className={className} viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <rect x="20.4839" y="8.63696" width="7.1455" height="7.1455" rx="2" fill="var(--void-accent)" opacity="0.85" />
    <rect x="8.19189" y="19.6877" width="7.1455" height="7.1455" rx="2" fill="var(--void-accent)" opacity="0.6" />
    <circle cx="10.8018" cy="11.2468" r="2.61" fill="var(--void-accent)" opacity="0.75" />
  </svg>
);

/** 引用摘要（长结构化内容的可读替代） */
export interface DshQuoteSummary {
  /** 行内短标签 */
  readonly label: string;
  /** 悬浮卡片首行（如文件路径） */
  readonly title: string;
  /** 次级说明（如行号范围） */
  readonly detail?: string;
  /** 主文本（如用户评论） */
  readonly body: string;
}

/** 引用移除动作（可编辑所有者提供） */
export interface DshQuotePreviewRemoval {
  /** 移除按钮可访问名 */
  readonly label: string;
  /** 移除整个引用节点 */
  readonly onRemove: () => void;
}

/** 引用预览 props（官方属性面） */
export interface DshQuotePreviewProps {
  /** 精确选中文本（summary 缺省时行内展示） */
  readonly text: string;
  /** 可读替代摘要 */
  readonly summary?: DshQuoteSummary;
  /** 可编辑草稿的移除动作（已发送引用省略） */
  readonly removal?: DshQuotePreviewRemoval;
}

/** 引用预览外壳（单行省略） */
const QuoteWrap = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  min-width: 0;
  padding: 1px 6px;
  border-left: 2px solid var(--void-accent);
  border-radius: var(--void-radius-2, 6px);
  background: var(--void-bg-2);
  color: var(--void-fg-2);
  font-size: 12px;
  line-height: 18px;
`;

/** 引用标记（引号图形） */
const QuoteMark = styled.span`
  display: inline-flex;
  align-items: center;
  flex: 0 0 auto;
  color: var(--void-fg-3);
`;

/** 引用正文（单行省略） */
const QuoteSource = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 引用移除按钮 */
const QuoteRemove = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex: 0 0 auto;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--void-fg-3);
  cursor: pointer;
  &:hover {
    color: var(--void-fg-1);
  }
`;

/**
 * 渲染一个紧凑引用预览（单行省略；完整文本经 title 提供）
 *
 * @param props 选中文本、可选摘要与可选移除动作
 * @returns 引用预览元素
 */
export const DshQuotePreview = (props: DshQuotePreviewProps): ReactElement => {
  const { text, summary, removal } = props;
  /** 完整文本（用于 title 悬浮提示） */
  const fullText = summary === undefined
    ? text
    : `${summary.title}${summary.detail === undefined ? '' : ' ' + summary.detail}\n${summary.body}`;
  /** 引用标记图形 */
  const mark = (
    <svg width={12} height={12} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M2.8125 0.583008L3.2002 1.16602C2.43912 1.6713 1.88491 2.41238 1.60547 3.25684H2.98926V6.70605H0V4.52148C1.96593e-05 2.70313 0.9109 1.00575 2.42578 0L2.8125 0.583008Z" fill="currentColor" transform="translate(6.8 2.4)" />
      <path d="M7.50781 0.583008L7.89551 1.16602C7.13443 1.6713 6.58022 2.41238 6.30078 3.25684H7.68457V6.70605H4.69531V4.52148C4.69533 2.70313 5.60621 1.00575 7.12109 0L7.50781 0.583008Z" fill="currentColor" transform="translate(6.8 2.4)" />
    </svg>
  );
  return (
    <QuoteWrap data-quote-preview="" title={fullText}>
      {removal === undefined ? (
        <QuoteMark aria-hidden="true">{mark}</QuoteMark>
      ) : (
        <QuoteRemove
          type="button"
          aria-label={removal.label}
          onPointerDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
          }}
          onKeyDown={(event) => {
            event.stopPropagation();
          }}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            removal.onRemove();
          }}
        >
          <QuoteMark aria-hidden="true">{mark}</QuoteMark>
        </QuoteRemove>
      )}
      <QuoteSource data-quote-preview-text="">
        {summary === undefined ? text : `${summary.label} ${summary.body}`}
      </QuoteSource>
    </QuoteWrap>
  );
};

/** Markdown 渲染标签面（官方 MarkdownLabels 消费子集） */
export interface DshMarkdownLabels {
  /** 代码块文案 */
  readonly code?: {
    /** 复制按钮文案 */
    readonly copyLabel?: string;
    /** 已复制文案 */
    readonly copiedLabel?: string;
    /** 工具栏文案 */
    readonly toolbarLabels?: { readonly codeLabel?: string; readonly wrapLabel?: string; readonly unwrapLabel?: string };
  };
  /** 脚注标题 */
  readonly footnotes?: string;
}

/** 路径图片解析器（官方 MarkdownPathImages 等价） */
export interface DshMarkdownPathImages {
  /** 将相对图片目的地解析为可显示 URL（undefined 时保持惰性） */
  resolve(value: string): string | undefined;
}

/** Markdown 正文 props（官方 MarkdownText 属性面） */
export interface DshMarkdownTextProps {
  /** Markdown 源文本 */
  readonly text: string;
  /** 是否流式输出中 */
  readonly streaming?: boolean;
  /** 本地化文案 */
  readonly labels?: DshMarkdownLabels;
  /** 行内代码文件提及解析器（宿主共享内核不消费） */
  readonly fileMentions?: unknown;
  /** 相对图片解析器 */
  readonly pathImages?: DshMarkdownPathImages;
  /** 版式变体 */
  readonly variant?: 'body' | 'compact';
  /** 原始 HTML 省略 */
  readonly omitHtml?: boolean;
  /** 标记为文本选择交互来源 */
  readonly textInteractionSource?: boolean;
}

/** 行内 Markdown 片段渲染（粗体与行内代码） */
function renderDshInlineMarkdown(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /\*\*([^*]+)\*\*|`([^`]+)`/g;
  let last = 0;
  let index = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    if (match[1] !== undefined) {
      nodes.push(<strong key={`${keyPrefix}-b${index}`}>{match[1]}</strong>);
    } else if (match[2] !== undefined) {
      nodes.push(<code key={`${keyPrefix}-c${index}`}>{match[2]}</code>);
    }
    last = match.index + match[0].length;
    index += 1;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

/** 增量块轻量渲染：标题、段落、粗体、行内代码、围栏代码与列表 */
function renderDshMarkdownBlocks(text: string): ReactNode[] {
  const blocks: ReactNode[] = [];
  const lines = text.split(/\r?\n/);
  let i = 0;
  let blockKey = 0;
  while (i < lines.length) {
    const line = lines[i] ?? '';
    if (line.startsWith('```')) {
      const code: string[] = [];
      i += 1;
      while (i < lines.length && !(lines[i] ?? '').startsWith('```')) {
        code.push(lines[i] ?? '');
        i += 1;
      }
      i += 1;
      blockKey += 1;
      blocks.push(<pre key={`code-${blockKey}`}><code>{code.join('\n')}</code></pre>);
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading !== null) {
      const level = Math.min((heading[1] ?? '#').length, 4);
      blockKey += 1;
      const Tag = (`h${level}`) as 'h1' | 'h2' | 'h3' | 'h4';
      blocks.push(<Tag key={`h-${blockKey}`}>{renderDshInlineMarkdown(heading[2] ?? '', `h${blockKey}`)}</Tag>);
      i += 1;
      continue;
    }
    if (/^\s*[-*]\s+/.test(line)) {
      const items: ReactNode[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i] ?? '')) {
        const itemText = (lines[i] ?? '').replace(/^\s*[-*]\s+/, '');
        blockKey += 1;
        items.push(<li key={`li-${blockKey}`}>{renderDshInlineMarkdown(itemText, `li${blockKey}`)}</li>);
        i += 1;
      }
      blockKey += 1;
      blocks.push(<ul key={`ul-${blockKey}`}>{items}</ul>);
      continue;
    }
    if (line.trim() === '') {
      i += 1;
      continue;
    }
    const paragraph: string[] = [];
    while (
      i < lines.length
      && (lines[i] ?? '').trim() !== ''
      && !(lines[i] ?? '').startsWith('```')
      && !/^(#{1,6})\s+/.test(lines[i] ?? '')
      && !/^\s*[-*]\s+/.test(lines[i] ?? '')
    ) {
      paragraph.push(lines[i] ?? '');
      i += 1;
    }
    blockKey += 1;
    blocks.push(<p key={`p-${blockKey}`}>{renderDshInlineMarkdown(paragraph.join(' '), `p${blockKey}`)}</p>);
  }
  return blocks;
}

/** Markdown 正文渲染：官方增量定界 + 宿主主题化 Markdown 内核 */
export const DshMarkdownText = memo(function DshMarkdownText(props: DshMarkdownTextProps): ReactElement {
  const { text, variant = 'body', textInteractionSource = false } = props;
  /** 当前明暗主题 */
  const colorScheme = useDomColorScheme();
  /** 跨流式更新延续的增量解析状态 */
  const blocksStateRef = useRef<MarkdownBlocksState>(createMarkdownBlocksState());
  /** 定稿块与实时尾部 */
  const blocks = useMemo(() => {
    const next = advanceMarkdownBlocks(blocksStateRef.current, text);
    blocksStateRef.current = next;
    return getMarkdownBlocks(next);
  }, [text]);
  /** 单块使用轻量语义渲染器，避免把聊天 Markdown 依赖拉入插件运行模块图 */
  const renderMarkdown = useCallback(
    (source: string) => <Fragment>{renderDshMarkdownBlocks(source)}</Fragment>,
    [],
  );
  /** 已定稿块按主题与源摘要复用 React 节点 */
  const renderFrame = useCallback(
    (source: string, sourceHash?: string) =>
      resolveMarkdownFrame({
        source,
        colorScheme,
        ...(sourceHash !== undefined ? { sourceHash } : {}),
        render: () => renderMarkdown(source),
      }),
    [colorScheme, renderMarkdown],
  );
  /** 流式尾部保持即时解析，结束后并入块缓存 */
  const tail = renderMarkdown(blocks.liveTail);
  return (
    <div
      className="ref-md-root"
      data-markdown-variant={variant === 'compact' ? 'compact' : undefined}
      data-text-interaction-source={textInteractionSource ? '' : undefined}
    >
      {blocks.stableBlocks.map((block, index) => (
        <Fragment key={`dsh-md-${index}`}>{renderFrame(block, blocks.stableHashes[index])}</Fragment>
      ))}
      {tail}
    </div>
  );
});

/** 详情文档展示态（官方 DetailDocumentState 全集） */
export type DshDetailDocumentState =
  | { readonly status: 'loading' }
  | { readonly status: 'found'; readonly markdown: string }
  | { readonly status: 'none' }
  | { readonly status: 'error'; readonly message: string };

/** 所有者跟踪的读取态（官方 DetailDocumentRead 全集） */
export type DshDetailDocumentRead =
  | undefined
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly markdown: string | undefined }
  | { readonly status: 'error'; readonly message: string };

/**
 * 把所有者读取态映射为详情文档展示态（官方 detailDocumentState 等价）
 *
 * @param read 所有者读取态；undefined 表示尚未开始
 * @returns 展示态
 */
export function detailDocumentState(read: DshDetailDocumentRead): DshDetailDocumentState {
  if (read?.status === 'ready') {
    return read.markdown === undefined ? { status: 'none' } : { status: 'found', markdown: read.markdown };
  }
  return read?.status === 'error' ? read : { status: 'loading' };
}

/** 详情文档界面文案（官方 DetailDocumentCopy 全集） */
export interface DshDetailDocumentCopy {
  readonly title: string;
  readonly loading: string;
  readonly retry: string;
  readonly copy: string;
  readonly copied: string;
  readonly codeBlock: string;
  readonly wrap: string;
  readonly unwrap: string;
  readonly footnotes: string;
}

/** 详情文档标签面（官方 DetailDocumentLabels 消费子集） */
export interface DshDetailDocumentLabels {
  readonly title: string;
  readonly loading: string;
  readonly retry: string;
  readonly markdown: DshMarkdownLabels;
}

/**
 * 由翻译文案组装引用稳定的详情文档标签（官方 useDetailDocumentLabels 等价）
 *
 * @param copy 界面文案
 * @returns 标签对象
 */
export function useDetailDocumentLabels(copy: DshDetailDocumentCopy): DshDetailDocumentLabels {
  const { title, loading, retry, footnotes } = copy;
  const { copy: copyLabel, copied: copiedLabel, codeBlock: codeLabel, wrap: wrapLabel, unwrap: unwrapLabel } = copy;
  /** Markdown 标签（同一批文案下引用稳定） */
  const markdown = useMemo((): DshMarkdownLabels => ({
    code: { copyLabel, copiedLabel, toolbarLabels: { codeLabel, wrapLabel, unwrapLabel } },
    footnotes,
  }), [copyLabel, copiedLabel, codeLabel, wrapLabel, unwrapLabel, footnotes]);
  return useMemo(() => ({ title, loading, retry, markdown }), [title, loading, retry, markdown]);
}

/** 详情文档骨架行 */
const DetailSkeleton = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px 0;
`;

/** 详情文档骨架条 */
const DetailSkeletonBar = styled.span<{ $short?: boolean }>`
  display: block;
  height: 10px;
  width: ${(props) => (props.$short === true ? '40%' : '100%')};
  border-radius: var(--void-radius-2, 6px);
  background: var(--void-bg-2);
`;

/** 详情文档失败提示 */
const DetailFailure = styled.div`
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  color: var(--void-fg-2);
`;

/** 详情文档错误行 */
const DetailErrorLine = styled.p`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  color: var(--void-danger, var(--void-accent));
  font-size: 12px;
`;

/** 详情文档重试按钮 */
const DetailRetryButton = styled.button`
  padding: 2px 10px;
  border: 1px solid var(--void-border-soft);
  border-radius: var(--void-radius-2, 6px);
  background: transparent;
  color: var(--void-fg-2);
  font-size: 12px;
  cursor: pointer;
  &:hover {
    background: var(--void-bg-2);
  }
`;

/** 详情文档滚动区 */
const DetailRegion = styled.div`
  max-height: 360px;
  overflow: auto;
  font-size: 12px;
  color: var(--void-fg-2);
`;

/** 详情文档 props（官方属性面） */
export interface DshDetailDocumentProps {
  /** 展示态 */
  readonly state: DshDetailDocumentState;
  /** 本地化标签 */
  readonly labels: DshDetailDocumentLabels;
  /** 相对图片解析器 */
  readonly images?: DshMarkdownPathImages;
  /** 失败后重试回调 */
  readonly onRetry: () => void;
}

/**
 * 渲染详情文档分区（官方 DetailDocument 等价：loading 骨架 / found 正文 / error 重试 / none 空）
 *
 * @param props 展示态、标签、图片解析与重试回调
 * @returns 分区元素或 null
 */
export function DshDetailDocument(props: DshDetailDocumentProps): ReactElement | null {
  const { state, labels, images, onRetry } = props;
  if (state.status === 'none') return null;
  if (state.status === 'found') {
    return (
      <section data-detail-document="">
        <DetailRegion role="region" aria-label={labels.title} tabIndex={0}>
          <DshMarkdownText text={state.markdown} labels={labels.markdown} pathImages={images} omitHtml />
        </DetailRegion>
      </section>
    );
  }
  if (state.status === 'error') {
    return (
      <section data-detail-document="">
        <DetailFailure>
          <DetailErrorLine role="alert">
            <DshStateDot state="error" />
            {state.message}
          </DetailErrorLine>
          <DetailRetryButton type="button" onClick={onRetry}>{labels.retry}</DetailRetryButton>
        </DetailFailure>
      </section>
    );
  }
  return (
    <section data-detail-document="">
      <DetailSkeleton role="status" aria-label={labels.loading} aria-busy="true">
        <DetailSkeletonBar />
        <DetailSkeletonBar />
        <DetailSkeletonBar $short />
      </DetailSkeleton>
    </section>
  );
}
/** DropZone 的视口矩形。 */
export interface DshDropZoneRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** 官方 DropZone 的宿主等价实现：覆盖指定矩形并在放下时回调。 */
export function DshDropZone({
  rect,
  icon,
  label,
  quiet = false,
  raised = false,
  onDrop,
}: {
  readonly rect: DshDropZoneRect;
  readonly icon: ReactNode;
  readonly label: string;
  readonly quiet?: boolean;
  readonly raised?: boolean;
  readonly onDrop: () => void;
}): ReactElement {
  const [over, setOver] = useState(false);
  const accept = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    setOver(true);
  };
  return (
    <div
      data-drop-zone=""
      data-active={over || undefined}
      data-quiet={quiet || undefined}
      data-raised={raised || undefined}
      style={{
        position: 'fixed',
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
        zIndex: raised ? 1300 : 1250,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        pointerEvents: 'auto',
      }}
      onDragEnter={accept}
      onDragOver={accept}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setOver(false);
        onDrop();
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '10px 14px',
          borderRadius: 12,
          border: `1px dashed ${over ? 'var(--void-accent)' : 'var(--void-border-2)'}`,
          background: 'var(--void-bg-elevated)',
          color: 'var(--void-fg-1)',
        }}
      >
        {icon}
        <span>{label}</span>
      </div>
    </div>
  );
}

/** 菜单材料的透传 div；IDE 全局菜单样式负责实际视觉。 */
export const DshMenuSurface = forwardRef<HTMLDivElement, ComponentPropsWithoutRef<'div'> & {
  readonly compact?: boolean;
  readonly phase?: 'enter' | 'dismiss' | 'replace';
}>(function DshMenuSurface({ compact: _compact, phase, className, ...props }, ref) {
  return <div {...props} ref={ref} data-menu-material="translucent" data-menu-phase={phase} className={className} />;
});