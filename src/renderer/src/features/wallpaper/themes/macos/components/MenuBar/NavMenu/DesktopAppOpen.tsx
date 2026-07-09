import React, { useCallback, useMemo } from 'react';
import type { MacMenuItem } from '../../../providers/ContextMenuProvider';
import styled from 'styled-components';
import { useDesktop } from '../../../providers/DesktopContext';
import {
  DockInitMenuLogo,
  DockInitMenuNames,
} from '../../../consts/dock';
import { Icon } from '../../../../../../../components/General';
import { createLaunchpadInternalDockItem } from '../../../utils/internalAppDockItem';

export const DesktopAppOpen: React.FC<{
  item: MacMenuItem;
  onDone?: () => void;
}> = ({ item, onDone }) => {
  const { openInternalApp } = useDesktop();

  const launchpadDockItem = useMemo(() => {
    return createLaunchpadInternalDockItem();
  }, []);

  const iconElement = useMemo(() => {
    const iconPath = DockInitMenuLogo[DockInitMenuNames.Launchpad];

    return (
      <Icon
        className="dskIcon prtclk"
        src={iconPath}
        pr
        width={20}
        menu="app"
        ext={undefined}
      />
    );
  }, []);

  const handleOpenLaunchpad = useCallback(() => {
    openInternalApp(launchpadDockItem);
    window.requestAnimationFrame(() => {
      onDone?.();
    });
  }, [launchpadDockItem, onDone, openInternalApp]);

  return (
    <Wrapper onClick={handleOpenLaunchpad}>
      <Row>
        <IconContainer>{iconElement}</IconContainer>
        <Label>{item.label || '桌面应用'}</Label>
        <Hint>启动台</Hint>
      </Row>
    </Wrapper>
  );
};

const IconContainer = styled.div`
  width: 20px;
  height: 20px;
  border-radius: 4px;
  margin-right: 8px;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
`;

const Wrapper = styled.div`
  padding: 12px;
  min-width: 220px;
  color: var(--theme-text-primary);
  cursor: pointer;
  border-radius: 8px;
  transition:
    background 0.2s ease,
    box-shadow 0.2s ease,
    border-color 0.2s ease;
  border: 1px solid transparent;
  background: transparent;

  &:hover {
    background: var(--theme-bg-tertiary);
    box-shadow: 0 2px 8px var(--theme-shadow);
    border-color: var(--theme-border-primary);
  }
`;

const Row = styled.div`
  display: flex;
  align-items: center;
`;

const Label = styled.span`
  flex: 1;
`;

const Hint = styled.span`
  font-size: 12px;
  color: var(--theme-text-secondary);
`;
