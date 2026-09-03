/** ide 独立页面 — 主布局壳 */
import React from 'react';
import { Outlet } from 'react-router-dom';
import { GlobalCss } from './Main.style';
import { useUserThemeContext } from './providers/userThemeConfig';
import styled from 'styled-components';
import { getAllColorRegister } from './utils/color';

/** 主布局壳 */
export const Main = () => {
  const { themeClassName } = useUserThemeContext();

  return (
    <Wrapper className={themeClassName}>
      <GlobalCss />
      <Outlet />
    </Wrapper>
  );
};

const Wrapper = styled.div`
  /* 铺满视口：为内部 height:100% 的布局壳（如 Async ref-shell）提供有效高度参照 */
  height: 100%;

  ${() => getAllColorRegister()}
`;
