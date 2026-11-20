import React from 'react';
import styled from 'styled-components';
import { DownloaderTheme } from '../../styles/tokens';

/** 标签项 */
export interface DownloaderTabItem {
  /** 唯一键 */
  key: string;
  /** 文案 */
  label: string;
  /** 图标 */
  icon?: React.ReactNode;
  /** 是否禁用 */
  disabled?: boolean;
}

/** 标签栏属性 */
export interface DownloaderTabsProps {
  /** 标签项 */
  items: DownloaderTabItem[];
  /** 当前激活键 */
  value: string;
  /** 切换回调 */
  onChange: (key: string) => void;
  /** 是否撑满宽度 */
  block?: boolean;
}

/** 标签栏容器 */
const TabsList = styled.div<{ $block?: boolean }>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: ${(props) => (props.$block ? '100%' : 'fit-content')};
  height: 40px;
  padding: 4px;
  border-radius: 10px;
  background: var(--dl-tab-background);
`;

/** 标签按钮 */
const TabButton = styled.button<{ $active: boolean; $block?: boolean }>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: calc(100% - 1px);
  flex: ${(props) => (props.$block ? 1 : 'none')};
  padding: 0 14px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: ${(props) => (props.$active ? 'var(--dl-background)' : 'transparent')};
  color: ${(props) =>
    props.$active ? 'var(--dl-foreground)' : 'var(--dl-muted-foreground)'};
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.medium};
  white-space: nowrap;
  cursor: pointer;
  outline: none;
  box-shadow: ${(props) => (props.$active ? '0 1px 2px rgb(0 0 0 / 6%)' : 'none')};
  transition: background-color 120ms ease, color 120ms ease;

  &:hover:not(:disabled) {
    color: var(--dl-foreground);
  }

  &:focus-visible {
    box-shadow: 0 0 0 1px var(--dl-focus-ring);
  }

  &:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
`;

/**
 * 下载中心标签栏
 * @param props 标签属性
 * @returns 标签栏元素
 */
export const DownloaderTabs: React.FC<DownloaderTabsProps> = ({
  items,
  value,
  onChange,
  block = false,
}: DownloaderTabsProps) => {
  return (
    <TabsList role="tablist" $block={block}>
      {items.map((item) => (
        <TabButton
          key={item.key}
          type="button"
          role="tab"
          aria-selected={value === item.key}
          $active={value === item.key}
          $block={block}
          disabled={item.disabled}
          onClick={() => onChange(item.key)}
        >
          {item.icon}
          {item.label}
        </TabButton>
      ))}
    </TabsList>
  );
};

/** 分段控制属性 */
export interface SegmentedOption {
  /** 值 */
  value: string;
  /** 文案 */
  label: string;
}

/** 分段控制属性 */
export interface DownloaderSegmentedProps {
  /** 选项 */
  options: SegmentedOption[];
  /** 当前值 */
  value: string;
  /** 切换回调 */
  onChange: (value: string) => void;
}

/** 分段控制容器 */
const SegmentedRoot = styled.div`
  display: flex;
  align-items: stretch;
  width: fit-content;
  padding: 2px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--dl-muted) 70%, transparent);
`;

/** 分段按钮 */
const SegmentedItem = styled.button<{ $active: boolean }>`
  height: 20px;
  padding: 0 8px;
  border: none;
  border-radius: 4px;
  background: ${(props) => (props.$active ? 'var(--dl-background)' : 'transparent')};
  color: ${(props) =>
    props.$active ? 'var(--dl-foreground)' : 'var(--dl-muted-foreground)'};
  font-size: ${DownloaderTheme.fontSize.micro};
  cursor: pointer;
  box-shadow: ${(props) => (props.$active ? '0 1px 2px rgb(0 0 0 / 8%)' : 'none')};
`;

/**
 * 下载中心分段控制
 * @param props 分段属性
 * @returns 分段控制元素
 */
export const DownloaderSegmented: React.FC<DownloaderSegmentedProps> = ({
  options,
  value,
  onChange,
}: DownloaderSegmentedProps) => {
  return (
    <SegmentedRoot role="group">
      {options.map((option) => (
        <SegmentedItem
          key={option.value}
          type="button"
          $active={value === option.value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </SegmentedItem>
      ))}
    </SegmentedRoot>
  );
};
