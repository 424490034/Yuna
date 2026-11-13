import React from 'react';
import { Dropdown, Popover, Tooltip } from 'antd';
import type { MenuProps } from 'antd';
import { useWindowWrapperConfigContext } from '../../../../providers/windowWrapperConfig';

/** 下拉菜单属性 */
export interface DownloaderDropdownProps {
  /** 触发元素 */
  trigger: React.ReactNode;
  /** 菜单项 */
  items: MenuProps['items'];
  /** 点击菜单项 */
  onSelect?: (key: string) => void;
  /** 弹出方向 */
  align?: 'start' | 'end';
  /** 是否禁用 */
  disabled?: boolean;
  /** 触发方式 */
  triggerType?: 'click' | 'contextMenu';
}

/**
 * 下载中心下拉菜单
 * 挂载到当前窗口容器，避免被其他窗口遮挡
 * @param props 下拉属性
 * @returns 下拉元素
 */
export const DownloaderDropdown: React.FC<DownloaderDropdownProps> = ({
  trigger,
  items,
  onSelect,
  align = 'end',
  disabled = false,
  triggerType = 'click',
}: DownloaderDropdownProps) => {
  const { containerId } = useWindowWrapperConfigContext();
  const getPopupContainer = () => {
    const container = containerId
      ? document.getElementById(containerId)
      : null;
    return container ?? document.body;
  };

  return (
    <Dropdown
      trigger={[triggerType]}
      disabled={disabled}
      classNames={{ root: 'dl-dropdown' }}
      getPopupContainer={getPopupContainer}
      menu={{
        items,
        onClick: ({ key }) => onSelect?.(key),
      }}
      placement={align === 'end' ? 'bottomRight' : 'bottomLeft'}
    >
      {trigger}
    </Dropdown>
  );
};

/** 气泡卡片属性 */
export interface DownloaderPopoverProps {
  /** 触发元素 */
  trigger: React.ReactNode;
  /** 内容 */
  content: React.ReactNode;
  /** 是否打开 */
  open?: boolean;
  /** 打开状态变化 */
  onOpenChange?: (open: boolean) => void;
  /** 弹出方向 */
  align?: 'start' | 'end';
}

/**
 * 下载中心气泡卡片
 * @param props 气泡属性
 * @returns 气泡元素
 */
export const DownloaderPopover: React.FC<DownloaderPopoverProps> = ({
  trigger,
  content,
  open,
  onOpenChange,
  align = 'end',
}: DownloaderPopoverProps) => {
  const { containerId } = useWindowWrapperConfigContext();
  const getPopupContainer = () => {
    const container = containerId
      ? document.getElementById(containerId)
      : null;
    return container ?? document.body;
  };

  return (
    <Popover
      trigger="click"
      content={content}
      open={open}
      onOpenChange={onOpenChange}
      overlayClassName="dl-popover"
      getPopupContainer={getPopupContainer}
      placement={align === 'end' ? 'bottomRight' : 'bottomLeft'}
    >
      {trigger}
    </Popover>
  );
};

/** 工具提示属性 */
export interface DownloaderTooltipProps {
  /** 提示内容 */
  title: React.ReactNode;
  /** 触发元素 */
  children: React.ReactNode;
  /** 展示方向 */
  placement?: 'top' | 'bottom' | 'left' | 'right';
}

/**
 * 下载中心工具提示
 * @param props 提示属性
 * @returns 提示元素
 */
export const DownloaderTooltip: React.FC<DownloaderTooltipProps> = ({
  title,
  children,
  placement = 'bottom',
}: DownloaderTooltipProps) => {
  const { containerId } = useWindowWrapperConfigContext();
  const getPopupContainer = () => {
    const container = containerId
      ? document.getElementById(containerId)
      : null;
    return container ?? document.body;
  };

  return (
    <Tooltip
      title={title}
      placement={placement}
      overlayClassName="dl-tooltip"
      getPopupContainer={getPopupContainer}
      mouseEnterDelay={0.4}
    >
      {children}
    </Tooltip>
  );
};
