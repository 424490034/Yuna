import React, { useCallback, useMemo } from 'react';
import { Button } from 'antd';
import { IconPack } from '../../../../../../../../../components/Icon';
import { Monitor, MonitorOne, SunOne, Sync } from '@icon-park/react';
import type { ControlCenterQuickToggleModel } from '../types';
import type { PetControlTileModel } from '../hooks/usePetControlTile';
import { PetTile } from './PetTile';

type ControlCenterQuickSettingsProps = {
  awake: ControlCenterQuickToggleModel;
  monitor: ControlCenterQuickToggleModel;
  pet: PetControlTileModel;
  quickDockSync: ControlCenterQuickToggleModel;
  onOpenSystem: () => void;
};

export const ControlCenterQuickSettings: React.FC<
  ControlCenterQuickSettingsProps
> = ({ awake, monitor, pet, quickDockSync, onOpenSystem }) => {
  // 专注模式按钮样式
  const awakeButtonClassName = useMemo(
    () =>
      `flex items-center justify-center transition-colors border-none ${
        awake.enabled
          ? 'bg-blue-500 hover:bg-blue-600 text-white'
          : 'bg-white/10 hover:bg-white/20'
      }`,
    [awake.enabled],
  );

  // 关闭显示器按钮样式
  const monitorButtonClassName = useMemo(
    () =>
      `flex items-center justify-center transition-colors border-none ${
        monitor.enabled
          ? 'bg-blue-500 hover:bg-blue-600 text-white'
          : 'bg-white/10 hover:bg-white/20'
      }`,
    [monitor.enabled],
  );

  // info 快捷应用同步按钮样式
  const quickDockSyncButtonClassName = useMemo(
    () =>
      `flex items-center justify-center transition-colors border-none ${
        quickDockSync.enabled
          ? 'bg-blue-500 hover:bg-blue-600 text-white'
          : 'bg-white/10 hover:bg-white/20'
      }`,
    [quickDockSync.enabled],
  );

  // 点击专注模式
  const onClickAwake = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      e.stopPropagation();
      void awake.onToggle();
    },
    [awake],
  );

  // 点击关闭显示器
  const onClickMonitor = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      e.stopPropagation();
      void monitor.onToggle();
    },
    [monitor],
  );

  // info 点击快捷应用同步开关
  const onClickQuickDockSync = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      e.stopPropagation();
      void quickDockSync.onToggle();
    },
    [quickDockSync],
  );

  // 点击打开系统设置
  const onClickOpenSystem = useCallback(() => {
    onOpenSystem();
  }, [onOpenSystem]);

  return (
    <>
      <div className="space-y-2">
        <div className="flex items-center justify-between p-3 bg-white/10 rounded-xl hover:bg-white/20 transition-colors cursor-pointer">
          <div className="flex items-center space-x-3">
            <IconPack
              Comp={SunOne}
              size={16}
              color="var(--theme-text-primary)"
            />
            <span
              className="text-sm font-medium"
              style={{ color: 'var(--theme-text-primary)' }}
            >
              专注模式
            </span>
          </div>
          <Button
            type="text"
            shape="circle"
            loading={awake.loading}
            onClick={onClickAwake}
            className={awakeButtonClassName}
            title="开启后,电脑不会进入休眠"
            icon={
              <IconPack
                Comp={SunOne}
                size={16}
                color={awake.enabled ? 'white' : 'var(--theme-text-primary)'}
              />
            }
          />
        </div>

        <div className="flex items-center justify-between p-3 bg-white/10 rounded-xl hover:bg-white/20 transition-colors cursor-pointer">
          <div className="flex items-center space-x-3">
            <IconPack
              Comp={Monitor}
              size={16}
              color="var(--theme-text-primary)"
            />
            <span
              className="text-sm font-medium"
              style={{ color: 'var(--theme-text-primary)' }}
            >
              关闭显示器
            </span>
          </div>
          <Button
            type="text"
            shape="circle"
            loading={monitor.loading}
            onClick={onClickMonitor}
            className={monitorButtonClassName}
            title="关闭显示器"
            icon={
              <IconPack
                Comp={MonitorOne}
                size={16}
                color={monitor.enabled ? 'white' : 'var(--theme-text-primary)'}
              />
            }
          />
        </div>

        <PetTile pet={pet} />

        {/* info 快捷应用同步开关 */}
        <div className="flex items-center justify-between p-3 bg-white/10 rounded-xl hover:bg-white/20 transition-colors cursor-pointer">
          <div className="flex items-center space-x-3">
            <IconPack Comp={Sync} size={16} color="var(--theme-text-primary)" />
            <span
              className="text-sm font-medium"
              style={{ color: 'var(--theme-text-primary)' }}
            >
              多显示器快捷应用共享
            </span>
          </div>
          <Button
            type="text"
            shape="circle"
            loading={quickDockSync.loading}
            onClick={onClickQuickDockSync}
            className={quickDockSyncButtonClassName}
            title="开启后所有窗口快捷应用同步"
            icon={
              <IconPack
                Comp={Sync}
                size={16}
                color={
                  quickDockSync.enabled ? 'white' : 'var(--theme-text-primary)'
                }
              />
            }
          />
        </div>
      </div>

      <div
        className="mt-4 pt-3 border-t"
        style={{ borderColor: 'var(--theme-glass-border)' }}
      >
        <button
          className="w-full bg-white/20 hover:bg-white/30 py-2 px-4 rounded-lg transition-colors text-sm font-medium"
          style={{ color: 'var(--theme-text-primary)' }}
          onClick={onClickOpenSystem}
        >
          系统设置...
        </button>
      </div>
    </>
  );
};
