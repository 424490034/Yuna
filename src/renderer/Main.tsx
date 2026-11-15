import React from 'react';
import { Outlet } from 'react-router-dom';
import { ConfigProvider, theme as antdTheme } from 'antd';
import locale from 'antd/lib/locale/zh_CN';
import styled from 'styled-components';
import { GlobalCss } from './Main.style';
import { Theme } from './src/consts/theme';
import { useUserThemeContext } from './src/providers/userThemeConfig';
import { getAllColorRegister } from './src/utils/color';

export const Main = () => {
  const { theme, themeClassName } = useUserThemeContext();
  // 跟随应用主题切换 antd 弹框与控件配色
  const algorithm =
    theme === Theme.Dark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm;

  return (
    <ConfigProvider locale={locale} theme={{ algorithm }}>
      <Wrapper className={themeClassName}>
        <GlobalCss />
        <Outlet />
      </Wrapper>
    </ConfigProvider>
  );
};

const Wrapper = styled.div`
  ${() => getAllColorRegister()}
`;
