import React, { useCallback, useMemo, useState } from 'react';
import styled from 'styled-components';
import { ApplicationMenu, Clipboard, FolderCode } from '@icon-park/react';
import { Icon } from '../../../../../../components/General';
import { IconPack } from '../../../../../../components/Icon';
import { Popover } from '../../../../../../components/Popover';
import { MacNavMenuConfig } from '../../consts/navMenu';
import { useClipboardMenuItems } from '../../hooks/navMenu/useClipboardMenuItems';
import { useDesktop } from '../../providers';
import type { MacMenuItem } from '../../providers/ContextMenuProvider';
import {
  createCommonFilesInternalDockItem,
  createLaunchpadInternalDockItem,
} from '../../utils/internalAppDockItem';
import { CommonFilesRootType } from '../../../../../../apis/commonFiles';
import { CommonFilesPopover } from './CommonFilesPopover';
import { MenuBarOverflow } from './MenuBarOverflow';
import { getNavMenuComponent } from './NavMenu/Registry';
import {
  MenuBarHighlight,
} from './MenuBarLayout';
import {
  MenuBarPosition,
  isMenuBarHorizontalPosition,
} from '../../consts/menuBar';

type LeftAppMenuProps = {
  menuBarPosition: MenuBarPosition;
};

export const LeftAppMenu = ({ menuBarPosition }: LeftAppMenuProps) => {
  const { openInternalApp } = useDesktop();
  const clipboardItems = useClipboardMenuItems();
  const launchpadDockItem = useMemo(() => createLaunchpadInternalDockItem(), []);
  const commonFilesDockItem = useMemo(() => createCommonFilesInternalDockItem(), []);

  const [activeSection, setActiveSection] = useState<string | null>(null);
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

  const handleSectionMouseEnter = useCallback((section: string) => {
    setActiveSection((prev) => (prev ? section : prev));
  }, []);

  const handleOpenLaunchpad = useCallback(() => {
    setActiveSection(null);
    openInternalApp(launchpadDockItem);
  }, [launchpadDockItem, openInternalApp]);

  const handleOpenCommonFiles = useCallback(
    (rootType: CommonFilesRootType) => {
      setActiveSection(null);
      openInternalApp(commonFilesDockItem, undefined, { rootType });
    },
    [commonFilesDockItem, openInternalApp],
  );

  const handleItemClick = useCallback((item: MacMenuItem) => {
    if (item.disabled) return;
    if (item.type === 'hr') return;
    setActiveSection(null);
  }, []);

  return (
    <Container $position={menuBarPosition}>
      <BrandIcon title="桌面应用" aria-label="桌面应用" data-icon-role="brand">
        <Icon src="yuna" pr width={36} menu="app" />
      </BrandIcon>

      <MenuBarOverflow
        menuBarPosition={menuBarPosition}
        popupPlacement={popupPlacement}
      >
        <EntryGroup $position={menuBarPosition}>
          <MenuBarHighlight
            $position={menuBarPosition}
            type="button"
            title="桌面应用"
            aria-label="桌面应用"
            onClick={handleOpenLaunchpad}
          >
            <IconPack Comp={ApplicationMenu} size={16} />
          </MenuBarHighlight>

        <Popover
          open={activeSection === '常用文件'}
          onOpenChange={(open) => setActiveSection(open ? '常用文件' : null)}
          trigger="click"
          placement={popupPlacement}
          color={'var(--theme-glass-bg)'}
          destroyOnHidden
          arrow={false}
          /* info WacOS panel_in/out（anim.rs:140-164），见 wacos.css .wacos-panel-* */
          motion={{ motionName: 'wacos-panel' }}
          styles={{
            root: {
              marginTop: 6,
              minWidth: 236,
            },
            container: {
              padding: 0,
              background: 'var(--theme-glass-bg)',
            },
          }}
          getPopupContainer={() =>
            document.querySelector('[data-menu-bar-popup-container="true"]') as HTMLElement
          }
          content={<CommonFilesPopover onSelect={handleOpenCommonFiles} />}
          zIndex={10001}
        >
          <MenuBarHighlight
            $position={menuBarPosition}
            type="button"
            title="常用文件"
            aria-label="常用文件"
            onMouseEnter={() => handleSectionMouseEnter('常用文件')}
          >
            <IconPack Comp={FolderCode} size={16} />
          </MenuBarHighlight>
        </Popover>

        <Popover
          open={activeSection === '剪贴板' && clipboardItems.length > 0}
          onOpenChange={(open) => setActiveSection(open ? '剪贴板' : null)}
          trigger="click"
          placement={popupPlacement}
          color={'var(--theme-glass-bg)'}
          destroyOnHidden
          arrow={false}
          /* info WacOS panel_in/out（anim.rs:140-164），见 wacos.css .wacos-panel-* */
          motion={{ motionName: 'wacos-panel' }}
          styles={{
            root: {
              marginTop: 6,
              minWidth: MacNavMenuConfig.width,
            },
            container: {
              padding: 0,
              background: 'var(--theme-glass-bg)',
            },
          }}
          getPopupContainer={() =>
            document.querySelector('[data-menu-bar-popup-container="true"]') as HTMLElement
          }
          content={
            <MenuPopoverWrapper style={{ maxHeight: MacNavMenuConfig.maxHeight }}>
              {clipboardItems.map((it, idx) => {
                if (it.type === 'hr') {
                  return <MenuSeparator key={`sep-${idx}`} />;
                }

                const Comp = getNavMenuComponent(it.key);
                if (Comp) {
                  return (
                    <Comp
                      key={`${it.key || it.label}-${idx}`}
                      item={it}
                      onDone={() => setActiveSection(null)}
                    />
                  );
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
          <MenuBarHighlight
            $position={menuBarPosition}
            type="button"
            title="剪贴板"
            aria-label="剪贴板"
            onMouseEnter={() => handleSectionMouseEnter('剪贴板')}
          >
            <IconPack Comp={Clipboard} size={16} />
          </MenuBarHighlight>
        </Popover>
        </EntryGroup>
      </MenuBarOverflow>
    </Container>
  );
};

const Container = styled.div<{ $position: MenuBarPosition }>`
  display: flex;
  align-items: center;
  gap: 4px;

  ${(p) =>
    !isMenuBarHorizontalPosition(p.$position)
      ? `
    width: 100%;
    flex-direction: column;
    gap: 8px;
  `
      : ''}
`;

const BrandIcon = styled.div`
  width: 28px;
  height: 28px;
  border: none;
  border-radius: 999px;
  background: transparent;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--wacos-menubar-fg-glass);
`;

const EntryGroup = styled.div<{ $position: MenuBarPosition }>`
  display: flex;
  align-items: center;
  gap: 2px;

  ${(p) =>
    !isMenuBarHorizontalPosition(p.$position)
      ? `
    flex-direction: column;
    gap: 4px;
    width: 100%;
  `
      : ''}
`;

/** 弹出菜单：Tahoe 卡片 12pt 圆角 + 无模糊玻璃着色（ctxmenu.rs:918-924） */
const MenuPopoverWrapper = styled.div`
  display: flex;
  flex-direction: column;
  padding: 5px;
  background: var(--wacos-menu-glass);
  color: var(--wacos-text-primary);
  border-radius: 12px;
  border: 1px solid var(--wacos-rim-outer);
  box-shadow: var(--wacos-shadow-menu);
  overflow-y: auto;
`;

/** 菜单行：行高 24、hover 圆角 8 + accent 高亮（ctxmenu.rs:876-916） */
const MenuItem = styled.div<{ $disabled: boolean }>`
  height: 24px;
  margin: 1px 0;
  padding: 0 9px;
  display: flex;
  align-items: center;
  border-radius: 8px;
  font-size: var(--wacos-menu-item-size);
  font-weight: 400;
  color: ${({ $disabled }) =>
    $disabled ? 'var(--wacos-text-disabled)' : 'var(--wacos-text-primary)'};
  cursor: ${({ $disabled }) => ($disabled ? 'not-allowed' : 'pointer')};
  transition: none;

  &:hover {
    background: var(--wacos-accent-selection);
    color: #fff;
  }

  &:hover .label {
    color: #fff;
  }

  .label {
    margin-left: 8px;
  }
`;

const MenuSeparator = styled.div`
  height: 1px;
  margin: 5px 10px;
  background: var(--wacos-separator-menu);
`;

const CheckDot = styled.div`
  width: 10px;
  height: 10px;
  border-radius: 2px;
  background: var(--wacos-accent);
`;

const SmallDot = styled.div`
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--wacos-text-secondary);
`;

const Spacer = styled.div`
  width: 10px;
  height: 10px;
`;
