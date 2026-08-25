import { useMemo } from 'react';
import { DesktopLnkQueryResponse, useDesktopLnk } from '../../../../../../../../../apis/desktop';
import { isDesktopLnk } from '../../../../../../../../../utils/desktopAppFilter';
import {
  DockInitMenuLogo,
  DockInitMenuNames,
  DockInitMenuOptions,
  SystemDockType,
} from '../../../../../consts/dock';
import { useDesktop } from '../../../../../providers';
import { LaunchpadAppItem } from '../types';

const createSearchableText = (parts: Array<string | undefined>): string => {
  return parts.filter(Boolean).join(' ').toLowerCase();
};

const getDesktopAppName = (lnkPath: string, name?: string): string => {
  if (name && name.trim().length > 0) return name;

  const normalizedPath = lnkPath.replace(/\\/g, '/');
  const fileName = normalizedPath.split('/').filter(Boolean).pop();
  const fallbackName = fileName?.replace(/\.lnk$/i, '');

  return fallbackName || '桌面应用';
};

export const useLaunchpadApps = (): {
  apps: LaunchpadAppItem[];
  isLoading: boolean;
} => {
  const [{ data, loading }] = useDesktopLnk();
  const { dockItems, quickDockItems } = useDesktop();

  const resp = data as DesktopLnkQueryResponse | undefined;

  const pinnedIds = useMemo(() => {
    return new Set(quickDockItems.map((item) => item.app.id));
  }, [quickDockItems]);

  const dockItemMap = useMemo(() => {
    return new Map(dockItems.map((item) => [item.id, item]));
  }, [dockItems]);

  const apps = useMemo(() => {
    const systemApps = DockInitMenuOptions.filter(
      (app) => app.type === SystemDockType.System,
    ).map<LaunchpadAppItem>((app) => ({
      id: app.id,
      name: app.name,
      icon: app.icon,
      source: 'system',
      dockType: app.type,
      launchValue: app.id,
      iconPath: app.icon,
      searchableText: createSearchableText([app.name, app.id]),
      isPinnedToDock: pinnedIds.has(app.id),
      dockItem: dockItemMap.get(app.id),
    }));

    const yuanApps = DockInitMenuOptions.filter(
      (app) => app.type === SystemDockType.YuanApp && app.id !== DockInitMenuNames.Launchpad,
    ).map<LaunchpadAppItem>((app) => ({
      id: app.id,
      name: app.name,
      icon: app.icon,
      source: 'yuna',
      dockType: app.type,
      launchValue: app.id,
      iconPath: app.icon,
      searchableText: createSearchableText([app.name, app.id]),
      isPinnedToDock: pinnedIds.has(app.id),
      dockItem: dockItemMap.get(app.id),
    }));

    // 仅展示桌面来源的快捷方式（用户桌面 + 公共桌面），开始菜单应用不混入
    const desktopApps = (resp?.lnkFiles ?? [])
      .filter(isDesktopLnk)
      .map<LaunchpadAppItem>((app) => {
      const name = getDesktopAppName(app.lnkPath, app.name);
      const iconPath = app.iconPath ?? DockInitMenuLogo.SETTINGS;

      return {
        id: app.lnkPath,
        name,
        icon: iconPath,
        source: 'desktop',
        dockType: SystemDockType.CustomApp,
        launchValue: app.lnkPath,
        desktopLnkPath: app.lnkPath,
        iconPath,
        searchableText: createSearchableText([name]),
        isPinnedToDock: pinnedIds.has(app.lnkPath),
      };
    });

    return [...yuanApps, ...systemApps, ...desktopApps];
  }, [dockItemMap, pinnedIds, resp]);

  return {
    apps,
    isLoading: Boolean(loading),
  };
};
