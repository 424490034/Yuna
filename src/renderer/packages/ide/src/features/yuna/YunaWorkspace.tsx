/**
 * Yuna 主工作区入口
 * 组装：yunaShell 注入（平台真壳桥优先，纯浏览器回落 mock） → I18nProvider → AppShellProviders → 主工作区壳
 */
import React from 'react';
import { installPlatformYunaShell } from './shell/platformYunaShell';
import { I18nProvider } from './i18n';
import { AppMainWorkspace } from './components/AppMainWorkspace';

// info Electron 环境注入平台真壳（窗口类 channel 经 nodeServer 打开真实独立窗口），浏览器环境回落 mock
installPlatformYunaShell();

/** Yuna 主工作区入口组件 */
export const YunaWorkspace = (): React.ReactElement => {
  return (
    <I18nProvider>
      <AppMainWorkspace />
    </I18nProvider>
  );
};
