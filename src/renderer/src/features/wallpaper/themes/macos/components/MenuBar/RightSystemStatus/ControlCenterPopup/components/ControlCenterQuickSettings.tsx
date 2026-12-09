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
  // 专注模式按钮样式（WacOS cc-tile on/off：开=白底深字，关=半透明；背景走 style）
  const awakeButtonClassName = useMemo(
    () =>
      `flex items-center justify-center transition-colors border-none`,
    [],
  );

  // 关闭显示器按钮样式
  const monitorButtonClassName = awakeButtonClassName;

  // info 快捷应用同步按钮样式
  const quickDockSyncButtonClassName = awakeButtonClassName;

  /** WacOS 磁贴开/关底色（central.rs:1413-1421） */
  const tileOnStyle = useCallback(
    (enabled: boolean): React.CSSProperties => ({
      background: enabled ? 'var(--wacos-cc-tile-on)' : 'var(--wacos-cc-tile)',
      border: '1px solid var(--wacos-cc-tile-line)',
      color: enabled ? '#1d1d1f' : 'var(--wacos-text-primary)',
    }),
    [],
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
        <div
          className="flex items-center justify-between p-3 cursor-pointer transition-colors"
          style={{
            borderRadius: 'var(--wacos-cc-tile-radius)',
            background: 'var(--wacos-cc-tile)',
            border: '1px solid var(--wacos-cc-tile-line)',
          }}
        >
          <div className="flex items-center space-x-3">
            <IconPack
              Comp={SunOne}
              size={16}
              color="var(--wacos-text-primary)"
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
            style={tileOnStyle(awake.enabled)}
            title="开启后,电脑不会进入休眠"
            icon={
              <IconPack
                Comp={SunOne}
                size={16}
                color={
                  awake.enabled ? '#1d1d1f' : 'var(--wacos-text-primary)'
                }
              />
            }
          />
        </div>

        <div
          className="flex items-center justify-between p-3 cursor-pointer transition-colors"
          style={{
            borderRadius: 'var(--wacos-cc-tile-radius)',
            background: 'var(--wacos-cc-tile)',
            border: '1px solid var(--wacos-cc-tile-line)',
          }}
        >
          <div className="flex items-center space-x-3">
            <IconPack
              Comp={Monitor}
              size={16}
              color="var(--wacos-text-primary)"
            />
            <span
              className="text-sm font-medium"
              style={{ color: 'var(--wacos-text-primary)' }}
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
            style={tileOnStyle(monitor.enabled)}
            title="关闭显示器"
            icon={
              <IconPack
                Comp={MonitorOne}
                size={16}
                color={
                  monitor.enabled ? '#1d1d1f' : 'var(--wacos-text-primary)'
                }
              />
            }
          />
        </div>

        <PetTile pet={pet} />

        {/* info 快捷应用同步开关 */}
        <div
          className="flex items-center justify-between p-3 cursor-pointer transition-colors"
          style={{
            borderRadius: 'var(--wacos-cc-tile-radius)',
            background: 'var(--wacos-cc-tile)',
            border: '1px solid var(--wacos-cc-tile-line)',
          }}
        >
          <div className="flex items-center space-x-3">
            <IconPack Comp={Sync} size={16} color="var(--wacos-text-primary)" />
            <span
              className="text-sm font-medium"
              style={{ color: 'var(--wacos-text-primary)' }}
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
            style={tileOnStyle(quickDockSync.enabled)}
            title="开启后所有窗口快捷应用同步"
            icon={
              <IconPack
                Comp={Sync}
                size={16}
                color={
                  quickDockSync.enabled
                    ? '#1d1d1f'
                    : 'var(--wacos-text-primary)'
                }
              />
            }
          />
        </div>
      </div>

      <div
        className="mt-4 pt-3 border-t"
        style={{ borderColor: 'var(--wacos-cc-tile-line)' }}
      >
        <button
          className="w-full py-2 px-4 transition-colors text-sm font-medium"
          style={{
            color: 'var(--wacos-text-primary)',
            background: 'var(--wacos-cc-tile)',
            border: '1px solid var(--wacos-cc-tile-line)',
            borderRadius: 'var(--wacos-control-radius)',
          }}
          onClick={onClickOpenSystem}
        >
          系统设置...
        </button>
      </div>
    </>
  );
};
