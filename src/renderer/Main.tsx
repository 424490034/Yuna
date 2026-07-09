import React from 'react';
import { Outlet } from 'react-router-dom';
import { GlobalCss } from './Main.style';
import { useUserThemeContext } from './src/providers/userThemeConfig';
import styled from 'styled-components';
import { getAllColorRegister } from './src/utils/color';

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
  ${() => getAllColorRegister()}
`;
