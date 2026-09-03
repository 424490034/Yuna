/**
 * Async 主工作区入口
 * 组装：asyncShell mock 注入 → I18nProvider → AppShellProviders → 主工作区壳
 */
import React from 'react';
import { installAsyncShellMock } from './mock/asyncShellMock';
import { I18nProvider } from './i18n';
import { AppMainWorkspace } from './components/AppMainWorkspace';

// 浏览器模式下注入 asyncShell mock（Electron preload 已注入时跳过）
installAsyncShellMock();

/** Async 主工作区入口组件 */
export const AsyncWorkspace = (): React.ReactElement => {
  return (
    <I18nProvider>
      <AppMainWorkspace />
    </I18nProvider>
  );
};
