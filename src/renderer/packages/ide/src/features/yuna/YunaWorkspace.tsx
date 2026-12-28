/**
 * Yuna 主工作区入口
 * 组装：yunaShell 注入（平台真壳桥优先，纯浏览器回落 mock） → I18nProvider → AppShellProviders → 主工作区壳
 */
import React from 'react';
import { installPlatformYunaShell } from '../../../../agent-chat/src/shell/platformYunaShell';
import { I18nProvider } from '../../../../agent-chat/src/i18n';
import { AppMainWorkspace } from './components/AppMainWorkspace';
import { usePcmVoiceStream } from './hooks/usePcmVoiceStream';
import { useRendererMemoryTelemetry } from './hooks/useRendererMemoryTelemetry';
import { PluginSlotActivatorMount } from './extensions/PluginSlotActivatorMount';
import { AppOverlayOutlet } from './extensions/AppOverlayOutlet';

// info Electron 环境注入平台真壳（窗口类 channel 经 nodeServer 打开真实独立窗口），浏览器环境回落 mock
installPlatformYunaShell();

/** 本地 TTS 连续流桥（仅订阅，不渲染） */
const PcmVoiceBridge = (): null => {
  usePcmVoiceStream();
  return null;
};

/** 渲染进程内存遥测桥（仅周期上报，不渲染） */
const RendererMemoryBridge = (): null => {
  useRendererMemoryTelemetry();
  return null;
};

/** Yuna 主工作区入口组件 */
export const YunaWorkspace = (): React.ReactElement => {
  return (
    <I18nProvider>
      <PcmVoiceBridge />
      <RendererMemoryBridge />
      {/* info 插件客户端槽位全局装配（唯一挂载点，设置面板不再重复装配） */}
      <PluginSlotActivatorMount />
      {/* info 插件全屏浮层出口（shell.overlay：dsh 桌宠 overlay 等，窗口根层固定定位） */}
      <AppOverlayOutlet />
      <AppMainWorkspace />
    </I18nProvider>
  );
};
