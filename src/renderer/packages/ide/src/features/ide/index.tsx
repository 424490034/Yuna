/**
 * ide - IDE 布局组件
 * 提供侧边导航 + 内容区 Outlet，作为 App 嵌套路由的布局层
 */
import React from 'react';
import styled from 'styled-components';
import { Outlet, NavLink } from 'react-router-dom';
import { Color } from '../../styles/Color';
import { FontSize } from '../../styles/FontSize';
import { FontWeight } from '../../styles/FontWeight';
import { Spacing } from '../../styles/Spacing';
import { Radius } from '../../styles/Radius';

/** IDE 布局组件 */
export const IdeLayout = (): React.ReactElement => {
  return (
    <Container>
      <Sidebar>
        <Brand>coding agent</Brand>
        <NavItem to="/home">首页</NavItem>
        <NavItem to="/editor">编辑器</NavItem>
        <NavItem to="/yuna">Yuna</NavItem>
      </Sidebar>
      <Main>
        <Outlet />
      </Main>
    </Container>
  );
};

const Container = styled.div`
  display: flex;
  width: 100%;
  height: 100%;
  background: ${Color.Background};
`;

const Sidebar = styled.aside`
  display: flex;
  flex-direction: column;
  gap: ${Spacing.XS};
  width: 200px;
  padding: ${Spacing.MD};
  border-right: 1px solid ${Color.BorderColor};
  background: ${Color.CardBg};
`;

const Brand = styled.div`
  margin-bottom: ${Spacing.LG};
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Bold};
  color: ${Color.Primary};
`;

const NavItem = styled(NavLink)`
  padding: ${Spacing.SM} ${Spacing.MD};
  border-radius: ${Radius.Small};
  font-size: ${FontSize.Medium};
  color: ${Color.TextPrimary};
  text-decoration: none;

  &.active {
    background: ${Color.PrimaryLight};
    color: ${Color.Primary};
  }
`;

const Main = styled.main`
  flex: 1;
  overflow: auto;
  padding: ${Spacing.LG};
`;
