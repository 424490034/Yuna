import React from 'react';
import styled from 'styled-components';
import { Icon } from '../../../components/General';
import { useAiTabConfigContext } from '../providers/useAiTabConfig';
import { useWindowDrag } from '../../../hooks/useWindowDrag';
import { SidebarMenu } from './SidebarMenu';

const SidebarContainer = styled.div`
  width: 64px;
  height: 100%;
  background-color: #222;
  color: white;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 20px 0;
  justify-content: space-between;
  position: relative;
  z-index: 5;
`;

const Logo = styled.div`
  font-size: 24px;
  font-weight: bold;
  margin-bottom: 30px;
  width: 36px;
  height: 36px;
`;

const Menu = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  flex-grow: 1;
`;

const FooterMenu = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
`;

const MenuItem = styled.div<{ active?: boolean }>`
  width: 40px;
  height: 40px;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 15px;
  border-radius: 8px;
  cursor: pointer;
  &:hover {
    background-color: #444;
  }
`;

const MenuIcon = styled.span`
  font-size: 20px;
`;

interface SidebarProps {
  app?: string;
  icon?: string;
  size?: string;
  name?: string;
  invert?: boolean;
}

const Wrapper = styled.div`
  height: 100%;
`;

const BorderContainerStyle = {
  borderBottomLeftRadius: '8px',
  borderTopLeftRadius: '8px',
};

export const Sidebar: React.FC<SidebarProps> = ({ app, invert, size }) => {
  const { activeTabKey, onUpdateTabKey, wnapp } = useAiTabConfigContext();

  const [, { toolDrag, toolClick }] = useWindowDrag({
    containerId: wnapp.icon + 'App',
    windowApp: wnapp,
  });

  return (
    <>
      <Wrapper
        onClick={toolClick}
        onMouseDown={size !== 'full' ? toolDrag : undefined}
        data-op="0"
      >
        <SidebarContainer
          style={size !== 'full' ? BorderContainerStyle : undefined}
        >
          <Logo onClick={toolClick}>
            <img src="img/icon/aiAgent.png" />
          </Logo>
          <Menu onClick={toolClick}>
            <SidebarMenu
              activeTab={activeTabKey}
              onTabChange={onUpdateTabKey}
            />
          </Menu>
          <FooterMenu
            onMouseDown={(e) => {
              e.stopPropagation();
              e.preventDefault();
            }}
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
            }}
          >
            <MenuItem>
              <MenuIcon>
                <Icon
                  invert={invert}
                  click={app}
                  payload="mnmz"
                  pr
                  src="minimize"
                  ui
                  width={20}
                />
              </MenuIcon>
            </MenuItem>
            <MenuItem>
              <MenuIcon>
                <Icon
                  invert={invert}
                  click={app}
                  ui
                  pr
                  width={20}
                  payload="mxmz"
                  src={size == 'full' ? 'maximize' : 'maxmin'}
                />
              </MenuIcon>
            </MenuItem>
            <MenuItem>
              <MenuIcon>
                <Icon
                  className="closeBtn"
                  invert={invert}
                  click={app}
                  payload="close"
                  pr
                  src="close"
                  ui
                  width={20}
                />
              </MenuIcon>
            </MenuItem>
          </FooterMenu>
        </SidebarContainer>
      </Wrapper>
    </>
  );
};
