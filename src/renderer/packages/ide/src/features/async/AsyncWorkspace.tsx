/**
 * Async 主工作区入口
 * 组装：asyncShell 注入（平台真壳桥优先，纯浏览器回落 mock） → I18nProvider → AppShellProviders → 主工作区壳
 */
import React from 'react';
import { installPlatformAsyncShell } from './shell/platformAsyncShell';
import { I18nProvider } from './i18n';
import { AppMainWorkspace } from './components/AppMainWorkspace';

// info Electron 环境注入平台真壳（窗口类 channel 经 nodeServer 打开真实独立窗口），浏览器环境回落 mock
installPlatformAsyncShell();

/** Async 主工作区入口组件 */
export const AsyncWorkspace = (): React.ReactElement => {
  return (
    <I18nProvider>
      <AppMainWorkspace />
    </I18nProvider>
  );
};
