// info QuickPanel — 建议面板组件
// info 接收建议项列表，支持键盘导航 + 鼠标选择
// info 由 Inputbar 通过 headless 模式桥接渲染（非 ReactRenderer 方式）
import React, { useCallback, useEffect, useRef } from 'react';
import type { Editor, Range } from '@tiptap/core';
import {
  PanelContainer,
  PanelItem,
  PanelIcon,
  PanelLabel,
  PanelDesc,
  PanelTitle,
  EmptyText,
} from './QuickPanelStyles';

// info SuggestionActionContext — action 命令执行上下文
export interface SuggestionActionContext {
  editor: Editor;
  range: Range;
}

// info 建议面板项类型
export interface QuickPanelItem {
  id: string;
  kind: 'command' | 'model' | 'knowledge' | 'file' | 'reference' | 'action';
  label: string;
  description?: string;
  icon?: string;
  promptText: string;
  // info 是否禁用该项
  disabled?: boolean;
  payload?: Record<string, unknown>;
  // info action 命令回调（kind='action' 时使用，直接执行操作而非插入 token）
  action?: (context: SuggestionActionContext) => void;
}

// info QuickPanel Props
export interface QuickPanelProps {
  items: QuickPanelItem[];
  onSelect: (item: QuickPanelItem) => void;
  selectedIndex: number;
  onSelectedIndexChange: (index: number) => void;
  query: string;
  loading?: boolean;
  title?: string;
}

// info 建议面板组件
export function QuickPanel(props: QuickPanelProps): React.ReactElement | null {
  const { items, onSelect, selectedIndex, onSelectedIndexChange, loading, title } =
    props;
  const containerRef = useRef<HTMLDivElement>(null);

  // info 选择变化时重置选中索引
  useEffect(() => {
    onSelectedIndexChange(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  // info 鼠标选择
  const handleSelect = useCallback(
    (index: number) => {
      if (items[index]) {
        onSelect(items[index]);
      }
    },
    [items, onSelect],
  );

  // info 鼠标悬停
  const handleMouseEnter = useCallback(
    (index: number) => {
      onSelectedIndexChange(index);
    },
    [onSelectedIndexChange],
  );

  // info 渲染为空状态
  if (!loading && items.length === 0) {
    return (
      <PanelContainer ref={containerRef}>
        {title && <PanelTitle>{title}</PanelTitle>}
        <EmptyText>无匹配项</EmptyText>
      </PanelContainer>
    );
  }

  // info 渲染加载状态
  if (loading) {
    return (
      <PanelContainer ref={containerRef}>
        {title && <PanelTitle>{title}</PanelTitle>}
        <EmptyText>加载中...</EmptyText>
      </PanelContainer>
    );
  }

  return (
    <PanelContainer ref={containerRef}>
      {title && <PanelTitle>{title}</PanelTitle>}
      {items.map((item, index) => (
        <PanelItem
          key={item.id}
          $selected={index === selectedIndex}
          onClick={() => handleSelect(index)}
          onMouseEnter={() => handleMouseEnter(index)}
        >
          {item.icon && <PanelIcon>{item.icon}</PanelIcon>}
          <PanelLabel>{item.label}</PanelLabel>
          {item.description && <PanelDesc>{item.description}</PanelDesc>}
        </PanelItem>
      ))}
    </PanelContainer>
  );
}