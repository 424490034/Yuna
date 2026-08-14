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
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';
import { CommonFilesRootType } from '../../../../../../apis/commonFiles';
import { CommonFilesPopover } from './CommonFilesPopover';
import { getNavMenuComponent } from './NavMenu/Registry';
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

      <EntryGroup $position={menuBarPosition}>
        <EntryButton
          type="button"
          title="桌面应用"
          aria-label="桌面应用"
          onClick={handleOpenLaunchpad}
        >
          <IconPack Comp={ApplicationMenu} size={16} />
        </EntryButton>

        <Popover
          open={activeSection === '常用文件'}
          onOpenChange={(open) => setActiveSection(open ? '常用文件' : null)}
          trigger="click"
          placement={popupPlacement}
          color={'var(--theme-glass-bg)'}
          destroyOnHidden
          arrow={false}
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
          <EntryButton
            type="button"
            title="常用文件"
            aria-label="常用文件"
            onMouseEnter={() => handleSectionMouseEnter('常用文件')}
          >
            <IconPack Comp={FolderCode} size={16} />
          </EntryButton>
        </Popover>

        <Popover
          open={activeSection === '剪贴板' && clipboardItems.length > 0}
          onOpenChange={(open) => setActiveSection(open ? '剪贴板' : null)}
          trigger="click"
          placement={popupPlacement}
          color={'var(--theme-glass-bg)'}
          destroyOnHidden
          arrow={false}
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

const BrandIcon = styled.div`
  width: 28px;
  height: 28px;
  border: none;
  border-radius: 999px;
  background: transparent;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--theme-text-primary);
`;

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

const MenuSeparator = styled.div`
  height: 1px;
  margin: 6px 8px;
  background: var(--theme-border-primary);
`;

const CheckDot = styled.div`
  width: 10px;
  height: 10px;
  border-radius: 2px;
  background: var(--theme-accent);
`;

const SmallDot = styled.div`
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--theme-text-secondary);
`;

const Spacer = styled.div`
  width: 10px;
  height: 10px;
`;
