import { useCallback, useEffect, useMemo } from 'react';
import {
  usePowerQuery,
  usePowerUpdate,
} from '../../../../../../../../../apis/power';
import {
  useMonitorQuery,
  useMonitorUpdate,
} from '../../../../../../../../../apis/monitor';
import { useDesktopSetting } from '../../../../../../../../../apis/desktop';
import { useDesktop } from '../../../../../providers/DesktopContext';
import type { ControlCenterQuickToggleModel } from '../types';
import { usePetControlTile } from './usePetControlTile';

type QuickSettingsModels = {
  awake: ControlCenterQuickToggleModel;
  monitor: ControlCenterQuickToggleModel;
  pet: ReturnType<typeof usePetControlTile>;
  quickDockSync: ControlCenterQuickToggleModel;
  onOpenSystem: () => void;
};

export const useQuickSettingsModels = (
  isOpen: boolean,
): QuickSettingsModels => {
  const [, openSystem] = useDesktopSetting();

  // info 获取桌面上下文中的快捷应用同步状态
  const { quickDockSyncEnabled, setQuickDockSyncEnabled } = useDesktop();

  // info 获取桌宠开关控制模型
  const pet = usePetControlTile(isOpen);

  const [{ data: isAwake, loading: awakeLoading }, checkAwake] =
    usePowerQuery();
  const [{ loading: toggleAwakeLoading }, setAwake] = usePowerUpdate();

  const [{ data: isMonitorOff, loading: monitorLoading }, checkMonitor] =
    useMonitorQuery();
  const [{ loading: toggleMonitorLoading }, setMonitor] = useMonitorUpdate();

  useEffect(() => {
    if (isOpen) {
      checkAwake();
      checkMonitor();
    }
  }, [isOpen, checkAwake, checkMonitor]);

  const onToggleAwake = useCallback(async () => {
    const nextStatus = !(isAwake ?? false);
    await setAwake({ data: { enable: nextStatus } });
    checkAwake();
  }, [isAwake, setAwake, checkAwake]);

  const onToggleMonitor = useCallback(async () => {
    const nextStatus = !(isMonitorOff ?? false);
    await setMonitor({ data: { turnOff: nextStatus } });
    checkMonitor();
  }, [isMonitorOff, setMonitor, checkMonitor]);

  // info 切换快捷应用同步模式
  const onToggleQuickDockSync = useCallback(async () => {
    setQuickDockSyncEnabled(!quickDockSyncEnabled);
  }, [quickDockSyncEnabled, setQuickDockSyncEnabled]);

  const awakeToggleLoading = useMemo(
    () => awakeLoading || toggleAwakeLoading,
    [awakeLoading, toggleAwakeLoading],
  );

  const monitorToggleLoading = useMemo(
    () => monitorLoading || toggleMonitorLoading,
    [monitorLoading, toggleMonitorLoading],
  );

  return {
    awake: {
      enabled: isAwake ?? false,
      loading: awakeToggleLoading,
      onToggle: onToggleAwake,
    },
    monitor: {
      enabled: isMonitorOff ?? false,
      loading: monitorToggleLoading,
      onToggle: onToggleMonitor,
    },
    pet,
    quickDockSync: {
      enabled: quickDockSyncEnabled,
      loading: false,
      onToggle: onToggleQuickDockSync,
    },
    onOpenSystem: openSystem,
  };
};
