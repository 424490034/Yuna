/**
 * Yuna 主工作区入口
 * 组装：yunaShell 注入（平台真壳桥优先，纯浏览器回落 mock） → I18nProvider → AppShellProviders → 主工作区壳
 */
import React from 'react';
import { installPlatformYunaShell } from './shell/platformYunaShell';
import { I18nProvider } from './i18n';
import { AppMainWorkspace } from './components/AppMainWorkspace';
import { usePcmVoiceStream } from './hooks/usePcmVoiceStream';
import { PluginSlotActivatorMount } from './extensions/PluginSlotActivatorMount';

// info Electron 环境注入平台真壳（窗口类 channel 经 nodeServer 打开真实独立窗口），浏览器环境回落 mock
installPlatformYunaShell();

/** 本地 TTS 连续流桥（仅订阅，不渲染） */
const PcmVoiceBridge = (): null => {
  usePcmVoiceStream();
  return null;
};

/** Yuna 主工作区入口组件 */
export const YunaWorkspace = (): React.ReactElement => {
  return (
    <I18nProvider>
      <PcmVoiceBridge />
      {/* info 插件客户端槽位全局装配（唯一挂载点，设置面板不再重复装配） */}
      <PluginSlotActivatorMount />
      <AppMainWorkspace />
    </I18nProvider>
  );
};
