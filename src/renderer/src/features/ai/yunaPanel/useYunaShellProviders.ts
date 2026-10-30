// info useYunaShellProviders — 为嵌入 yuna 面板组装真实壳上下文 Provider
// info 数据来自 yuna 的 useSettings / useWorkspaceManager 与当前 I18n 上下文，不伪造线程或设置数据
import { useMemo } from 'react';
import {
  AppShellProviders,
  defaultAppearanceSettingsForScheme,
  useI18n,
  useSettings,
  useWorkspaceManager,
} from '../../../../packages/ide/src/features/yuna/panelEntry';
import { Theme } from '../../../consts/theme';
import { createYunaSettingsShell, useYunaSettingsBootstrap } from './modelBridge';
import type {
  UseYunaShellProvidersParams,
  YunaShellProviderProps,
} from './types';

// info 空实现：壳上下文里宿主暂不承载的状态写入
const NOOP = (): void => undefined;

// info 布局切片：嵌入态固定 agent 布局，仅用于满足面板读取契约
const CHROME_LAYOUT: YunaShellProviderProps['chromeLayout'] = {
  ipcOk: '',
  setIpcOk: NOOP,
  layoutPinnedBySurface: true,
  appSurface: 'agent',
  shellLayoutStorageKey: 'terminal-ai-drawer:shell-layout',
  sidebarLayoutStorageKey: 'terminal-ai-drawer:sidebar-layout',
};

// info 取当前窗口的 yuna 壳桥（主应用未安装时为空，yuna hooks 会回落到安全默认值）
function resolveYunaShell(): Window['yunaShell'] {
  if (typeof window === 'undefined') {
    return undefined;
  }
  return window.yunaShell;
}

// info 组装嵌入面板所需的五个壳上下文切片
export function useYunaShellProviders(
  params: UseYunaShellProvidersParams,
): YunaShellProviderProps {
  const { theme, workspacePath } = params;
  const { t, locale, setLocale } = useI18n();
  const shell = resolveYunaShell();
  // info 真实工作区状态（终端目录由调用方传入，供设置读取项目级配置）
  const workspaceManager = useWorkspaceManager(shell);
  // info 当前生效工作区（调用方优先，其次工作区管理器）
  const effectiveWorkspace = workspacePath ?? workspaceManager.workspace;
  // info 无 yunaShell 时用 nodeServer 设置壳承接 settings 读写，不伪造其它通道
  const settingsShell = useMemo(() => shell ?? createYunaSettingsShell(), [shell]);
  // info 真实设置数据：无 yunaShell 时经设置桥加载，其余能力保持安全空值
  const settings = useSettings(settingsShell, t, effectiveWorkspace);
  // info 首次挂载触发 nodeServer 设置加载并把快照注入 yuna settings
  useYunaSettingsBootstrap({
    applyLoadedSettings: settings.applyLoadedSettings,
  });

  // info 壳核心：窗口桥、翻译与语言切换
  const chromeCore = useMemo<YunaShellProviderProps['chromeCore']>(
    () => ({ shell, t, setLocale, locale }),
    [shell, t, setLocale, locale],
  );

  // info 主题：主应用主题映射为 yuna 明暗方案，外观使用对应默认值
  const chromeTheme = useMemo<YunaShellProviderProps['chromeTheme']>(() => {
    const effectiveScheme = theme === Theme.Dark ? 'dark' : 'light';
    return {
      colorMode: effectiveScheme,
      setColorMode: NOOP,
      appearanceSettings: defaultAppearanceSettingsForScheme(effectiveScheme),
      setAppearanceSettings: NOOP,
      effectiveScheme,
      setTransitionOrigin: NOOP,
      monacoChromeTheme: '',
    };
  }, [theme]);

  // info 设置切片：补齐 Provider 契约要求的设置页打开基础方法
  const settingsSlice = useMemo<YunaShellProviderProps['settings']>(
    () => ({
      ...settings,
      openSettingsPageBase: settings.openSettingsPage,
    }),
    [settings],
  );

  // info 返回可直接展开到 <AppShellProviders> 的参数
  return useMemo(
    () => ({
      chromeCore,
      chromeLayout: CHROME_LAYOUT,
      chromeTheme,
      workspace: workspaceManager,
      settings: settingsSlice,
    }),
    [chromeCore, chromeTheme, workspaceManager, settingsSlice],
  );
}

// info 供适配层复用的 Provider 组件引用
export { AppShellProviders };
