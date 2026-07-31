// info QuickPanelList — 面板列表项和底部栏组件
// info 包含 QuickPanelRow（列表行）、QuickPanelFooter（底部栏）和导航辅助函数
// info 基于 Cherry Studio list.tsx 迁移
import type { ReactNode, Ref } from 'react';
import {
  PanelFooter,
  PanelFooterLeft,
  PanelFooterRight,
  PanelFooterKeyGroup,
  PanelRow,
  PanelRowContent,
  PanelRowIcon,
  PanelRowLabel,
  PanelRowSuffix,
  PanelRowDescription,
} from './QuickPanelStyles';

// info 面板行数据接口
export interface QuickPanelRowData {
  id?: string;
  label: ReactNode | string;
  description?: ReactNode | string;
  icon?: ReactNode | string;
  suffix?: ReactNode | string;
  disabled?: boolean;
  isSelected?: boolean;
  isMenu?: boolean;
  fixedToBottom?: boolean;
}

// info 面板底部栏 Props
interface QuickPanelFooterProps {
  title?: ReactNode;
  showPageHint?: boolean;
  assistiveKey?: string;
  assistiveKeyActive?: boolean;
  confirmLabel?: ReactNode;
  containerRef?: Ref<HTMLDivElement>;
}

// info 只读面板头部 Props
interface QuickPanelReadOnlyHeaderProps {
  title?: ReactNode;
  onClose: () => void;
}

// info 面板行 Props
interface QuickPanelRowProps<T extends QuickPanelRowData> {
  active: boolean;
  dataId?: string;
  hoverEnabled?: boolean;
  item: T;
  onSelect: () => void;
  readOnly?: boolean;
  selected?: boolean;
}

// info 获取第一个可选中项的索引
export function firstQuickPanelSelectableIndex(
  items: readonly { disabled?: boolean }[],
): number {
  return items.findIndex((item) => !item.disabled);
}

// info 获取所有可选中项的索引列表
function selectableIndexes(items: readonly { disabled?: boolean }[]): number[] {
  return items.flatMap((item, index) => (item.disabled ? [] : [index]));
}

// info 移动可选中项的索引（支持循环）
export function moveQuickPanelSelectableIndex(
  items: readonly { disabled?: boolean }[],
  index: number,
  offset: number,
  options: { wrap: boolean },
): number {
  const indexes = selectableIndexes(items);
  if (indexes.length === 0) return -1;

  if (index === -1) {
    return offset < 0 ? indexes[indexes.length - 1] : indexes[0];
  }

  const currentPosition = indexes.indexOf(index);
  const basePosition = currentPosition === -1 ? 0 : currentPosition;
  const nextPosition = basePosition + offset;

  if (options.wrap) {
    return indexes[
      ((nextPosition % indexes.length) + indexes.length) % indexes.length
    ];
  }

  return indexes[Math.min(Math.max(nextPosition, 0), indexes.length - 1)];
}

// info 只读面板头部组件
// info 当面板处于只读模式时显示标题和关闭按钮
export function QuickPanelReadOnlyHeader({
  onClose,
  title,
}: QuickPanelReadOnlyHeaderProps) {
  return (
    <div
      style={{
        display: 'flex',
        width: '100%',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '16px',
        padding: '8px 12px 7px 12px',
      }}
    >
      <div
        style={{
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          fontWeight: 500,
          fontSize: '13px',
          color: 'var(--text-primary)',
        }}
      >
        {title || ''}
      </div>
      <button
        type="button"
        style={{
          flexShrink: 0,
          borderRadius: '6px',
          padding: '2px 6px',
          fontSize: '12px',
          color: 'var(--text-secondary)',
          border: 'none',
          background: 'transparent',
          cursor: 'pointer',
          transition: 'background-color 0.15s, color 0.15s',
        }}
        onClick={(event) => {
          event.stopPropagation();
          onClose();
        }}
      >
        关闭
      </button>
    </div>
  );
}

// info 面板底部栏组件
export function QuickPanelFooter({
  assistiveKey,
  assistiveKeyActive = false,
  confirmLabel,
  containerRef,
  showPageHint = false,
  title,
}: QuickPanelFooterProps) {
  return (
    <PanelFooter ref={containerRef}>
      <PanelFooterLeft>{title || ''}</PanelFooterLeft>
      <PanelFooterRight>
        <PanelFooterKeyGroup>ESC 关闭</PanelFooterKeyGroup>
        <PanelFooterKeyGroup>▲▼ 选择</PanelFooterKeyGroup>
        {assistiveKey && showPageHint ? (
          <PanelFooterKeyGroup $active={assistiveKeyActive}>
            {assistiveKey}+▲▼ 翻页
          </PanelFooterKeyGroup>
        ) : null}
        <PanelFooterKeyGroup>
          Tab/↩ {confirmLabel ?? '确认'}
        </PanelFooterKeyGroup>
      </PanelFooterRight>
    </PanelFooter>
  );
}

// info 面板行组件
export function QuickPanelRow<T extends QuickPanelRowData>({
  active,
  dataId,
  hoverEnabled = true,
  item,
  onSelect,
  readOnly = false,
  selected = false,
}: QuickPanelRowProps<T>) {
  const isReadOnlyLocked = (readOnly ?? false) && !item.fixedToBottom;
  const suffixContent = item.suffix ? (
    item.suffix
  ) : selected ? (
    '✓'
  ) : item.isMenu && !item.disabled && !readOnly ? (
    '›'
  ) : null;
  const canHover = hoverEnabled && !isReadOnlyLocked && !item.disabled;
  const isUnavailable = isReadOnlyLocked || (item.disabled ?? false);

  return (
    <PanelRow
      data-active={active}
      data-id={dataId}
      data-selected={selected ? '' : undefined}
      role="button"
      aria-current={active ? 'true' : undefined}
      aria-disabled={isUnavailable}
      tabIndex={isUnavailable ? -1 : 0}
      $active={active}
      $disabled={isUnavailable}
      $selected={!isReadOnlyLocked && selected}
      $canHover={canHover}
      onClick={(event) => {
        event.stopPropagation();
        if (isUnavailable) return;
        onSelect();
      }}
      onKeyDown={(event) => {
        if (isUnavailable || !['Enter', ' '].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        onSelect();
      }}
    >
      <PanelRowContent>
        {item.icon ? <PanelRowIcon>{item.icon}</PanelRowIcon> : null}
        <PanelRowLabel>{item.label}</PanelRowLabel>
      </PanelRowContent>
      <PanelRowSuffix>
        {item.description ? (
          <PanelRowDescription>{item.description}</PanelRowDescription>
        ) : null}
        {suffixContent ? <span>{suffixContent}</span> : null}
      </PanelRowSuffix>
    </PanelRow>
  );
}