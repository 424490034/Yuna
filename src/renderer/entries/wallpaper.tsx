import React from 'react';
import { createRoot } from 'react-dom/client';
import styled from 'styled-components';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { injectBrowserMock } from '../browserMock';

// info 非 Electron 环境注入 window.electron mock，防止页面直接崩溃
injectBrowserMock();

import '../entries/base.css';
import '../setupAxios';
import dayjs from 'dayjs';
import 'dayjs/locale/zh-cn';
import store from '../src/reducers';
import { GlobalConfigProvider } from '../src/providers/globalConfig';
import { WallpaperPage } from '../src/features/wallpaper';
import { FileeTaskProgressLayer } from '../src/features/wallpaper/themes/macos/components/FileeTaskProgress';
import { getAllColorRegister } from '../src/utils/color';
import { UserThemeProvider, useUserThemeContext } from '../src/providers/userThemeConfig';

// info 壁纸内 macOS 日历等组件依赖 dayjs 中文 locale（月份/星期文案），与主入口保持一致
dayjs.locale('zh-cn');

const container = document.getElementById('root') as HTMLElement;
const root = createRoot(container);

// info 把窗口地址栏查询串（wallpaperId/pattern）交给内存路由，供 useRouteData 读取
const initialEntry = `/${window.location.search}`;

// info 主题色 CSS 变量注册容器
const ThemeVars = styled.div`
  ${() => getAllColorRegister()}
`;

// info 壁纸窗口内层容器：同时提供主题类名与主题色 CSS 变量（任务栏磁贴等依赖 var(--xxx)）
const ThemedWallpaper = () => {
  const { themeClassName } = useUserThemeContext();
  return (
    <ThemeVars className={themeClassName}>
      <WallpaperPage />
      <FileeTaskProgressLayer />
    </ThemeVars>
  );
};

// info 壁纸窗口根组件：仅装配壁纸页面所需 Provider（redux + 主题 + 全局音量配置），不加载主应用入口
root.render(
  <MemoryRouter initialEntries={[initialEntry]}>
    <Provider store={store}>
      <UserThemeProvider>
        <GlobalConfigProvider>
          <ThemedWallpaper />
        </GlobalConfigProvider>
      </UserThemeProvider>
    </Provider>
  </MemoryRouter>,
);
