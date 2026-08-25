import { useCallback } from 'react';
import { useDesktop, MacMenuItem, useContextMenu } from '../providers';
import { MacContextActionKeys } from '../consts/contextMenu/contextMenuKeys';
import {
  useOpenDeskApp,
  useOpenDeskAppExplore,
} from '../../../../../apis/contextMenu/desktopApp';
import {
  useContextMenuOpenCmd,
  useContextMenuOpenPowerShell,
  useContextMenuOpenCodeCliWithFeedback,
} from '../../../../../apis/contextMenu/basicsOrder';
import { useNavActionHandlers } from './navMenu/useNavActionHandlers';
import { getNavMenuComponent } from '../components/MenuBar/NavMenu/Registry';
import { type App, DockInitMenuNames, DockPosition, SystemDockType } from '../consts/dock';
import { MenuBarPosition } from '../consts/menuBar';
import { useRouteData } from '../../../../../hooks/useRouteData';
import { useMacOSSettings } from '../hooks/useMacOSSettings';
import {
  useDesktopVideoLastCheckout,
  useDesktopVideoNextCheckout,
  useDesktopPlayControlQuery,
  useDesktopPlayControlEdit,
} from '../../../../videoDesktop/apis/control';
import { DesktopPlayKeys } from '../../../../videoDesktop/consts/desktopPlay';
import { IconSize } from '../consts/dock';
import { DesktopAppViewMode, useWindowViewMode } from '../providers';

import { useSystemStart } from './useSystemStart';
import {
  AudioVisualizationVariant,
  AudioVisualizationVariantKeys,
} from '../../../components/AudioVisualization/consts/types';
import {
  AudioFrequencySource,
  AudioFrequencySourceKeys,
} from '../../../components/AudioVisualization/types/audioFrequencyConsts';
import {
  useAIKKVoiceToggle,
  useAIKKVoiceEngineSet,
  useAIKKScreenshot,
  useAIKKChatReset,
  useAIKKVoiceCacheGenerate,
  useAIKKVoiceCacheClear,
} from '../../../../../apis/ai/aiKK';

export type MacContextActionResult = {
  type: 'handled' | 'component' | 'ignore' | 'close';
  componentItem?: MacMenuItem;
};

const resolveProjectId = (params?: MacMenuItem['params']) => {
  const projectId = params?.projectId;

  if (typeof projectId !== 'string' && typeof projectId !== 'number') {
    return undefined;
  }

  const parsedProjectId = Number(projectId);

  return Number.isFinite(parsedProjectId) ? parsedProjectId : undefined;
};

export const useMacContextAction = () => {
  const {
    setPureWallpaperMode,
    toggleQuickDockItem,
    addQuickDockItem,
    removeQuickDockItem,
    openInternalApp,
    dockItems,
    pinTemporaryItem,
  } = useDesktop();
  const {
    setIconSize,
    setShowDesktopIcons,
    showDesktopIcons,
    setMacOSPerformanceMonitorEnabled,
    setMacOSAudioVisualizationEnabled,
    setMacOSAudioVisualizationVariant,
    setMacOSAudioVisualizationAudioSource,
    setMacOSKKOrbFixedPositionEnabled,
    setMacOSKKOrbVoiceEnabled,
    setMacOSKKOrbVoiceEngine,
  } = useContextMenu();
  const { dockPosition, menuBarPosition, updateSettings } = useMacOSSettings();
  const { setDesktopAppViewMode } = useWindowViewMode();
  const [, openDeskApp] = useOpenDeskApp();
  const [, openDeskAppExplore] = useOpenDeskAppExplore();
  const { handle: handleNavAction } = useNavActionHandlers();

  const [, openCmd] = useContextMenuOpenCmd();
  const [, openPowerShell] = useContextMenuOpenPowerShell();
  const openCodeCli = useContextMenuOpenCodeCliWithFeedback();

  const [, { getRouteData }] = useRouteData();
  const wallpaperId = getRouteData('wallpaperId') as string;

  const [{ data: control }, refreshControl] = useDesktopPlayControlQuery();
  const [, updateControl] = useDesktopPlayControlEdit();
  const [, lastVideoFetch] = useDesktopVideoLastCheckout();
  const [, nextVideoFetch] = useDesktopVideoNextCheckout();
  const [, { onDockInitAppStart }] = useSystemStart();

  /** 精灵球 API hooks */
  const [, voiceToggleFetch] = useAIKKVoiceToggle();
  const [, voiceEngineSetFetch] = useAIKKVoiceEngineSet();
  const [, screenshotFetch] = useAIKKScreenshot();
  const [, chatResetFetch] = useAIKKChatReset();
  const [, voiceCacheGenerateFetch] = useAIKKVoiceCacheGenerate();
  const [, voiceCacheClearFetch] = useAIKKVoiceCacheClear();

  const resolveLayoutSettings = useCallback(
    (
      nextDockPosition?: DockPosition,
      nextMenuBarPosition?: MenuBarPosition,
    ) => {
      const hasNextDockPosition = typeof nextDockPosition !== 'undefined';
      const hasNextMenuBarPosition = typeof nextMenuBarPosition !== 'undefined';
      const resolvedDockPosition = nextDockPosition ?? dockPosition;
      const resolvedMenuBarPosition = nextMenuBarPosition ?? menuBarPosition;

      if (String(resolvedDockPosition) !== String(resolvedMenuBarPosition)) {
        return {
          dockPosition: resolvedDockPosition,
          menuBarPosition: resolvedMenuBarPosition,
        };
      }

      if (hasNextDockPosition && !hasNextMenuBarPosition) {
        return {
          dockPosition: resolvedDockPosition,
          menuBarPosition: String(dockPosition) as MenuBarPosition,
        };
      }

      if (!hasNextDockPosition && hasNextMenuBarPosition) {
        return {
          dockPosition: String(menuBarPosition) as DockPosition,
          menuBarPosition: resolvedMenuBarPosition,
        };
      }

      return {
        dockPosition: resolvedDockPosition,
        menuBarPosition: String(dockPosition) as MenuBarPosition,
      };
    },
    [dockPosition, menuBarPosition],
  );

  const handleAction = useCallback(
    async (item: MacMenuItem): Promise<MacContextActionResult> => {
      if (item.disabled || item.type === 'hr') {
        return { type: 'ignore' };
      }

      // 检查是否是组件类型菜单
      const Cmp = item.key ? getNavMenuComponent(item.key) : null;
      if (Cmp) {
        return { type: 'component', componentItem: item };
      }

      // 处理导航栏动作
      if (handleNavAction(item)) {
        return { type: 'handled' };
      }

      // 处理特定上下文菜单动作
      switch (item.action) {
        case MacContextActionKeys.ControlOpen:
          setPureWallpaperMode(true);
          return { type: 'handled' };

        case MacContextActionKeys.ControlHidden:
          setPureWallpaperMode(false);
          return { type: 'handled' };

        case MacContextActionKeys.ChangeIconSize: {
          const size = item.payload as IconSize;
          if (size) {
            setIconSize(size);
          }
          return { type: 'handled' };
        }

        case MacContextActionKeys.DeskToggleIcons: {
          setShowDesktopIcons(!showDesktopIcons);
          return { type: 'handled' };
        }

        case MacContextActionKeys.OpenTerminal: {
          const projectId = item.params?.projectId;
          if (projectId) {
            openCmd({ data: { projectId: Number(projectId) } });
          } else {
            openCmd({ data: {} });
          }
          return { type: 'handled' };
        }

        case MacContextActionKeys.OpenPershell: {
          const projectId = item.params?.projectId;
          if (projectId) {
            openPowerShell({ data: { projectId: Number(projectId) } });
          } else {
            openPowerShell({ data: {} });
          }
          return { type: 'handled' };
        }

        case MacContextActionKeys.OpenCodeCli: {
          const toolId = item.params?.toolId;
          const projectId =
            typeof item.params?.projectId === 'number'
              ? item.params.projectId
              : undefined;
          if (typeof toolId === 'string' && toolId.length > 0) {
            openCodeCli(toolId, projectId);
          }
          return { type: 'handled' };
        }

        case MacContextActionKeys.OpenTerminalIntegration: {
          const projectId = resolveProjectId(item.params);

          void window.electron?.terminalIntegration.openWindow(
            projectId === undefined ? undefined : { projectId },
          );

          return { type: 'handled' };
        }

        case MacContextActionKeys.OpenDesktopApp: {
          const lp = item.params?.lnkPath;
          if (typeof lp === 'string' && lp.length > 0) {
            openDeskApp({ data: { lnkPath: lp } });
          }
          return { type: 'handled' };
        }

        case MacContextActionKeys.SystemDockOpen: {
          const appId = item.params?.lnkPath;
          if (typeof appId === 'string' && appId.length > 0) {
            const openHandler = onDockInitAppStart(appId);
            const dockItem = dockItems.find((d) => d.id === appId);

            if (openHandler) {
              openHandler();
            } else if (dockItem && dockItem.type === SystemDockType.YuanApp) {
              openInternalApp(dockItem);
            }
          }
          return { type: 'handled' };
        }

        case MacContextActionKeys.DockOpen: {
          const lp = item.params?.lnkPath;
          if (typeof lp === 'string' && lp.length > 0) {
            const dockItem = dockItems.find((d) => d.id === lp);
            if (dockItem && dockItem.type === SystemDockType.YuanApp) {
              openInternalApp(dockItem);
            } else if (
              dockItem &&
              dockItem.type === SystemDockType.System
            ) {
              const openHandler = onDockInitAppStart(lp);
              if (openHandler) openHandler();
            } else {
              openDeskApp({ data: { lnkPath: lp } });
            }
          }
          return { type: 'handled' };
        }

        case MacContextActionKeys.DockRemove: {
          const lp = item.params?.lnkPath;
          const iconPath = item.params?.iconPath;
          if (typeof lp === 'string' && lp.length > 0) {
            const app: App = {
              id: lp,
              name: item.label,
              icon: typeof iconPath === 'string' ? iconPath : '',
              isRunning: false,
              isMinimized: false,
              type: SystemDockType.CustomApp,
            };
            toggleQuickDockItem(app);
          }
          return { type: 'handled' };
        }

        // info 固定临时应用到快捷栏
        case MacContextActionKeys.DockPin: {
          const lp = item.params?.lnkPath;
          if (typeof lp === 'string' && lp.length > 0) {
            pinTemporaryItem(lp);
          }
          return { type: 'handled' };
        }

        case MacContextActionKeys.DockPositionChange: {
          const position = item.payload as DockPosition | undefined;
          if (position && Object.values(DockPosition).includes(position)) {
            const nextSettings = resolveLayoutSettings(position, undefined);
            await updateSettings(nextSettings);
          }
          return { type: 'handled' };
        }

        case MacContextActionKeys.MenuBarPositionChange: {
          const position = item.payload as MenuBarPosition | undefined;
          if (position && Object.values(MenuBarPosition).includes(position)) {
            const nextSettings = resolveLayoutSettings(undefined, position);
            await updateSettings(nextSettings);
          }
          return { type: 'handled' };
        }

        case MacContextActionKeys.LaunchpadAppOpen: {
          const launchValue = item.params?.launchValue;
          const source = item.params?.source;

          if (typeof launchValue !== 'string' || launchValue.length === 0) {
            return { type: 'handled' };
          }

          // 兼容旧版本 source 标识 'yuan'
          if (source === 'yuna' || source === 'yuan') {
            const dockItem = dockItems.find((dockItem) => dockItem.id === launchValue);

            if (dockItem) {
              openInternalApp(dockItem);
            }

            return { type: 'handled' };
          }

          if (source === 'system') {
            const openHandler = onDockInitAppStart(launchValue);

            if (openHandler) {
              openHandler();
            }

            return { type: 'handled' };
          }

          const desktopLnkPath = item.params?.desktopLnkPath;
          const lnkPath =
            typeof desktopLnkPath === 'string' && desktopLnkPath.length > 0
              ? desktopLnkPath
              : launchValue;
          openDeskApp({ data: { lnkPath } });
          return { type: 'handled' };
        }

        case MacContextActionKeys.LaunchpadAppAddToDock: {
          const launchValue = item.params?.launchValue;
          const appName = item.params?.appName;
          const iconPath = item.params?.iconPath;
          const dockType = item.params?.dockType;

          if (
            typeof launchValue === 'string' &&
            typeof appName === 'string' &&
            typeof iconPath === 'string' &&
            Object.values(SystemDockType).includes(dockType as SystemDockType)
          ) {
            const app: App = {
              id: launchValue,
              name: appName,
              icon: iconPath,
              isRunning: false,
              isMinimized: false,
              type: dockType as SystemDockType,
            };

            addQuickDockItem(app);
          }

          return { type: 'handled' };
        }

        case MacContextActionKeys.LaunchpadAppRemoveFromDock: {
          const launchValue = item.params?.launchValue;

          if (typeof launchValue === 'string' && launchValue.length > 0) {
            removeQuickDockItem(launchValue);
          }

          return { type: 'handled' };
        }

        case MacContextActionKeys.LaunchpadViewModeChange: {
          const viewMode = item.payload as DesktopAppViewMode | undefined;

          if (viewMode) {
            setDesktopAppViewMode(viewMode);
          }

          return { type: 'handled' };
        }

        case MacContextActionKeys.OpenExplorerPath: {
          const path = item.params?.path ?? item.params?.desktopLnkPath ?? item.params?.lnkPath;
          const select = item.params?.select;

          if (typeof path === 'string' && path.length > 0) {
            openDeskAppExplore({
              data: {
                path,
                select: typeof select === 'boolean' ? select : true,
              },
            });
          }

          return { type: 'handled' };
        }

        case MacContextActionKeys.WindowSystemPerformanceScreen: {
          const openHandler = onDockInitAppStart(
            DockInitMenuNames.ScreenSetting,
          );
          if (openHandler) {
            openHandler();
          }
          return { type: 'handled' };
        }

        case MacContextActionKeys.WindowSystemPerformanceOpen: {
          setMacOSPerformanceMonitorEnabled(true);
          return { type: 'handled' };
        }

        case MacContextActionKeys.WindowSystemPerformanceClose: {
          setMacOSPerformanceMonitorEnabled(false);
          return { type: 'handled' };
        }

        case MacContextActionKeys.AudioVisualizationOpen: {
          setMacOSAudioVisualizationEnabled(true);
          return { type: 'handled' };
        }

        case MacContextActionKeys.AudioVisualizationClose: {
          setMacOSAudioVisualizationEnabled(false);
          return { type: 'handled' };
        }

        case MacContextActionKeys.AudioVisualizationVariantChange: {
          const nextVariant = item.payload as
            | AudioVisualizationVariant
            | undefined;
          const variants = Object.values(
            AudioVisualizationVariantKeys,
          ) as AudioVisualizationVariant[];
          if (nextVariant && variants.includes(nextVariant)) {
            setMacOSAudioVisualizationVariant(nextVariant);
          }
          return { type: 'handled' };
        }

        case MacContextActionKeys.AudioVisualizationAudioSourceChange: {
          const nextSource = item.payload as AudioFrequencySource | undefined;
          const sources = Object.values(
            AudioFrequencySourceKeys,
          ) as AudioFrequencySource[];
          if (nextSource && sources.includes(nextSource)) {
            setMacOSAudioVisualizationAudioSource(nextSource);
          }
          return { type: 'handled' };
        }

        case MacContextActionKeys.WallpaperPrev: {
          await lastVideoFetch({
            data: {
              wallpaperWindowId: wallpaperId,
            },
          });
          refreshControl();
          return { type: 'handled' };
        }

        case MacContextActionKeys.WallpaperNext: {
          await nextVideoFetch({
            data: {
              wallpaperWindowId: wallpaperId,
            },
          });
          refreshControl();
          return { type: 'handled' };
        }

        case MacContextActionKeys.WallpaperPlayPause: {
          const nextStatus =
            control?.playStatus === DesktopPlayKeys.Pause
              ? DesktopPlayKeys.Play
              : DesktopPlayKeys.Pause;
          await updateControl({
            data: {
              playStatus: nextStatus,
            },
          });
          refreshControl();
          return { type: 'handled' };
        }

        case MacContextActionKeys.KKOrbFixedPositionChange: {
          const enabled = item.payload === 'true';
          setMacOSKKOrbFixedPositionEnabled(enabled);
          return { type: 'handled' };
        }

        case MacContextActionKeys.KKOrbVoiceToggle: {
          const voiceEnabled = item.payload === 'true';
          setMacOSKKOrbVoiceEnabled(voiceEnabled);
          voiceToggleFetch({ data: { enabled: voiceEnabled } });
          return { type: 'handled' };
        }

        case MacContextActionKeys.KKOrbVoiceEngineChange: {
          const engine = item.payload as 'edge' | 'minimax';
          if (engine) {
            setMacOSKKOrbVoiceEngine(engine);
            voiceEngineSetFetch({ data: { engine } });
          }
          return { type: 'handled' };
        }

        case MacContextActionKeys.KKOrbScreenshot: {
          screenshotFetch({ data: { reason: 'context-menu' } });
          return { type: 'handled' };
        }

        case MacContextActionKeys.KKOrbChatReset: {
          chatResetFetch({ data: { agentId: undefined } });
          return { type: 'handled' };
        }

        case MacContextActionKeys.KKOrbVoiceCacheGenerate: {
          voiceCacheGenerateFetch({ data: { force: false } });
          return { type: 'handled' };
        }

        case MacContextActionKeys.KKOrbVoiceCacheClear: {
          voiceCacheClearFetch();
          return { type: 'handled' };
        }
      }

      return { type: 'close' };
    },
    [
      setPureWallpaperMode,
      openDeskApp,
      openDeskAppExplore,
      handleNavAction,
      toggleQuickDockItem,
      addQuickDockItem,
      removeQuickDockItem,
      lastVideoFetch,
      nextVideoFetch,
      refreshControl,
      updateControl,
      wallpaperId,
      control?.playStatus,
      setIconSize,
      setShowDesktopIcons,
      showDesktopIcons,
      onDockInitAppStart,
      setMacOSPerformanceMonitorEnabled,
      setMacOSAudioVisualizationEnabled,
      setMacOSAudioVisualizationVariant,
      setMacOSAudioVisualizationAudioSource,
      setMacOSKKOrbFixedPositionEnabled,
      setMacOSKKOrbVoiceEnabled,
      setMacOSKKOrbVoiceEngine,
      openInternalApp,
      dockItems,
      openCmd,
      openPowerShell,
      openCodeCli,
      voiceToggleFetch,
      voiceEngineSetFetch,
      screenshotFetch,
      chatResetFetch,
      voiceCacheGenerateFetch,
      voiceCacheClearFetch,
      pinTemporaryItem,
      setDesktopAppViewMode,
      updateSettings,
      resolveLayoutSettings,
    ],
  );

  return { handleAction };
};
