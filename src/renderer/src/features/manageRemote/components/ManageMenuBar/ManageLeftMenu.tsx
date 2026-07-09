import React, { useCallback, useMemo, useState } from 'react';
import styled from 'styled-components';
import { FolderCode, Clipboard } from '@icon-park/react';
import { IconPack } from '../../../../components/Icon';
import { Popover } from '../../../../components/Popover';
import { MacNavMenuConfig } from '../../consts/navMenu';
import { useClipboardMenuItems } from './hooks/useClipboardMenuItems';
import { useDesktop } from '../../providers';
import type { MacMenuItem } from '../../consts/contextMenu';
import { createCommonFilesInternalDockItem } from '../../utils/internalAppDockItem';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { CommonFilesRootType } from '../../../../apis/commonFiles';
import { CommonFilesPopover } from './CommonFilesPopover';
import {
  MenuBarPosition,
  isMenuBarHorizontalPosition,
} from '../../consts/menuBar';

// info 左侧菜单属性类型
type ManageLeftMenuProps = {
  menuBarPosition: MenuBarPosition;
};

/**
 * 综合管理页左侧菜单（裁剪版）
 * 仅保留常用文件和剪贴板入口，移除品牌图标和启动台
 */
export const ManageLeftMenu = ({ menuBarPosition }: ManageLeftMenuProps) => {
  // info 桌面上下文：打开内置应用
  const { openInternalApp } = useDesktop();

  // info 当前激活的弹出区域
  const [activeSection, setActiveSection] = useState<string | null>(null);

  // info 剪贴板菜单项（弹层打开时自动刷新）
  const clipboardItems = useClipboardMenuItems(
    activeSection === '剪贴板',
  );

  // info 常用文件 Dock 项
  const commonFilesDockItem = useMemo(
    () => createCommonFilesInternalDockItem(),
    [],
  );

  // info 弹出层定位方向
  const popupPlacement = useMemo(() => {
    if (menuBarPosition === MenuBarPosition.Left) {
      return 'right' as const;
    }

    if (menuBarPosition === MenuBarPosition.Right) {
      return 'left' as const;
    }

    if (menuBarPosition === MenuBarPosition.Bottom) {
      return 'top' as const;
    }

    return 'bottom' as const;
  }, [menuBarPosition]);

  // info 鼠标悬停切换弹出区域
  const handleSectionMouseEnter = useCallback((section: string) => {
    setActiveSection((prev) => (prev ? section : prev));
  }, []);

  // info 打开常用文件
  const handleOpenCommonFiles = useCallback(
    (rootType: CommonFilesRootType) => {
      setActiveSection(null);
      openInternalApp(commonFilesDockItem, undefined, { rootType });
    },
    [commonFilesDockItem, openInternalApp],
  );

  // info 点击菜单项关闭弹出层
  const handleItemClick = useCallback((item: MacMenuItem) => {
    if (item.disabled) return;
    if (item.type === 'hr') return;
    setActiveSection(null);
  }, []);

  return (
    <Container $position={menuBarPosition}>
      <EntryGroup $position={menuBarPosition}>
        {/* info 常用文件 */}
        <Popover
          open={activeSection === '常用文件'}
          onOpenChange={(open: boolean) =>
            setActiveSection(open ? '常用文件' : null)
          }
          trigger="click"
          placement={popupPlacement}
          color={'var(--theme-glass-bg)'}
          destroyOnHidden
          arrow={false}
          styles={{
            root: { marginTop: 6, minWidth: 236 },
            container: { padding: 0, background: 'var(--theme-glass-bg)' },
          }}
          getPopupContainer={() =>
            document.querySelector(
              '[data-menu-bar-popup-container="true"]',
            ) as HTMLElement
          }
          content={<CommonFilesPopover onSelect={handleOpenCommonFiles} />}
          zIndex={10001}
        >
          <EntryButton
            type="button"
            title="常用文件"
            aria-label="常用文件"
            onMouseEnter={() => handleSectionMouseEnter('常用文件')}
          >
            <IconPack Comp={FolderCode} size={16} />
          </EntryButton>
        </Popover>

        {/* info 剪贴板 */}
        <Popover
          open={activeSection === '剪贴板' && clipboardItems.length > 0}
          onOpenChange={(open: boolean) =>
            setActiveSection(open ? '剪贴板' : null)
          }
          trigger="click"
          placement={popupPlacement}
          color={'var(--theme-glass-bg)'}
          destroyOnHidden
          arrow={false}
          styles={{
            root: { marginTop: 6, minWidth: MacNavMenuConfig.width },
            container: { padding: 0, background: 'var(--theme-glass-bg)' },
          }}
          getPopupContainer={() =>
            document.querySelector(
              '[data-menu-bar-popup-container="true"]',
            ) as HTMLElement
          }
          content={
            <MenuPopoverWrapper
              style={{ maxHeight: MacNavMenuConfig.maxHeight }}
            >
              {clipboardItems.map((it, idx) => {
                if (it.type === 'hr') {
                  return <MenuSeparator key={`sep-${idx}`} />;
                }

                return (
                  <MenuItem
                    key={`${it.key || it.label}-${idx}`}
                    $disabled={!!it.disabled}
                    onClick={() => handleItemClick(it)}
                  >
                    {it.checked ? <CheckDot /> : it.dot ? <SmallDot /> : <Spacer />}
                    <span className="label">{it.label}</span>
                  </MenuItem>
                );
              })}
            </MenuPopoverWrapper>
          }
          zIndex={10001}
        >
          <EntryButton
            type="button"
            title="剪贴板"
            aria-label="剪贴板"
            onMouseEnter={() => handleSectionMouseEnter('剪贴板')}
          >
            <IconPack Comp={Clipboard} size={16} />
          </EntryButton>
        </Popover>
      </EntryGroup>
    </Container>
  );
};

// info 容器样式
const Container = styled.div<{ $position: MenuBarPosition }>`
  display: flex;
  align-items: center;
  gap: 8px;

  ${(p) =>
    !isMenuBarHorizontalPosition(p.$position)
      ? `
    width: 100%;
    flex-direction: column;
    gap: 12px;
  `
      : ''}
`;

// info 入口分组容器
const EntryGroup = styled.div<{ $position: MenuBarPosition }>`
  display: flex;
  align-items: center;
  gap: 6px;

  ${(p) =>
    !isMenuBarHorizontalPosition(p.$position)
      ? `
    flex-direction: column;
    gap: 8px;
    width: 100%;
  `
      : ''}
`;

// info 入口按钮
const EntryButton = styled.button`
  width: 28px;
  height: 28px;
  border: none;
  border-radius: 8px;
  background: transparent;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  color: var(--theme-text-secondary);
  transition: background-color 0.2s ease, color 0.2s ease;

  &:hover {
    background: rgba(255, 255, 255, 0.08);
    color: var(--theme-text-primary);
  }
`;

// info 菜单弹出层包裹
const MenuPopoverWrapper = styled.div`
  display: flex;
  flex-direction: column;
  padding: 8px 0;
  backdrop-filter: var(--theme-glass-backdrop);
  background: var(--theme-glass-bg);
  color: var(--theme-text-primary);
  border-radius: 8px;
  box-shadow: 0 8px 24px var(--theme-shadow);
  overflow-y: auto;
`;

// info 菜单项
const MenuItem = styled.div<{ $disabled: boolean }>`
  height: 28px;
  padding: 0 16px;
  display: flex;
  align-items: center;
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Regular};
  color: ${({ $disabled }) =>
    $disabled ? 'var(--theme-text-secondary)' : 'var(--theme-text-primary)'};
  opacity: ${({ $disabled }) => ($disabled ? 0.6 : 1)};
  cursor: ${({ $disabled }) => ($disabled ? 'not-allowed' : 'pointer')};
  transition: all 0.2s ease;

  &:hover {
    background: var(--theme-bg-tertiary);
  }

  .label {
    margin-left: 8px;
  }
`;

// info 分隔线
const MenuSeparator = styled.div`
  height: 1px;
  margin: 6px 8px;
  background: var(--theme-border-primary);
`;

// info 勾选标记
const CheckDot = styled.div`
  width: 10px;
  height: 10px;
  border-radius: 2px;
  background: var(--theme-accent);
`;

// info 小圆点
const SmallDot = styled.div`
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--theme-text-secondary);
`;

// info 占位符
const Spacer = styled.div`
  width: 10px;
  height: 10px;
`;
