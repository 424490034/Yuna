import React from 'react';
import styled from 'styled-components';
import { DownloaderTheme } from '../../styles/tokens';
import { DownloaderTooltip } from '../ui/Menu';

/** 工具栏容器 */
export const Toolbar = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  min-width: 0;
  flex: 1;
`;

/** 工具按钮组 */
export const ToolbarGroup = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  height: 40px;
  padding: 3px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--dl-border) 70%, transparent);
  background: color-mix(in srgb, var(--dl-background) 70%, transparent);
  backdrop-filter: blur(10px) saturate(1.03);
`;

/** 工具按钮 */
const ToolButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: var(--dl-foreground);
  cursor: pointer;
  outline: none;
  transition: background-color 120ms ease;

  &:hover:not(:disabled) {
    background: var(--dl-accent);
  }

  &:focus-visible {
    box-shadow: 0 0 0 2px var(--dl-focus-ring);
  }

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  & > svg {
    width: 18px;
    height: 18px;
    opacity: 0.9;
  }
`;

/** 工具按钮属性 */
export interface ToolbarButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** 提示文案 */
  label: string;
  /** 图标 */
  icon: React.ReactNode;
}

/**
 * 工具栏图标按钮
 * @param props 按钮属性
 * @returns 按钮元素
 */
export const ToolbarButton: React.FC<ToolbarButtonProps> = ({
  label,
  icon,
  ...rest
}: ToolbarButtonProps) => {
  return (
    <DownloaderTooltip title={label}>
      <ToolButton type="button" aria-label={label} title={label} {...rest}>
        {icon}
      </ToolButton>
    </DownloaderTooltip>
  );
};

/** 搜索框容器 */
const SearchRoot = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  height: 40px;
  width: 240px;
  flex-shrink: 1;
  min-width: 120px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--dl-border) 70%, transparent);
  background: color-mix(in srgb, var(--dl-background) 70%, transparent);
  backdrop-filter: blur(10px) saturate(1.03);

  &:focus-within {
    border-color: var(--dl-focus-ring);
  }

  & > svg {
    width: 16px;
    height: 16px;
    flex-shrink: 0;
    color: var(--dl-muted-foreground);
  }
`;

/** 搜索输入 */
const SearchInput = styled.input`
  width: 100%;
  min-width: 0;
  height: 34px;
  border: none;
  background: transparent;
  color: var(--dl-foreground);
  font-size: ${DownloaderTheme.fontSize.form};
  outline: none;

  &::placeholder {
    color: var(--dl-muted-foreground);
  }
`;

/** 搜索属性 */
export interface ToolbarSearchProps {
  /** 搜索值 */
  value: string;
  /** 变更回调 */
  onChange: (value: string) => void;
  /** 占位文案 */
  placeholder: string;
  /** 图标 */
  icon: React.ReactNode;
}

/**
 * 工具栏搜索框
 * @param props 搜索属性
 * @returns 搜索元素
 */
export const ToolbarSearch: React.FC<ToolbarSearchProps> = ({
  value,
  onChange,
  placeholder,
  icon,
}: ToolbarSearchProps) => {
  return (
    <SearchRoot>
      {icon}
      <SearchInput
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
    </SearchRoot>
  );
};
