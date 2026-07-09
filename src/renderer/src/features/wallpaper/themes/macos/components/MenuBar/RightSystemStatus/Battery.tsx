import React, { useEffect, useCallback, useMemo } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { AllReducers } from '../../../../../../../reducers';
import { IconPack } from '../../../../../../../components/Icon';
import { BatteryFull } from '@icon-park/react';

interface BatteryManager extends EventTarget {
  charging: boolean;
  chargingTime: number;
  dischargingTime: number;
  level: number;
  onchargingchange: ((this: BatteryManager, ev: Event) => void) | null;
  onchargingtimechange: ((this: BatteryManager, ev: Event) => void) | null;
  ondischargingtimechange: ((this: BatteryManager, ev: Event) => void) | null;
  onlevelchange: ((this: BatteryManager, ev: Event) => void) | null;
}

interface NavigatorWithBattery extends Navigator {
  getBattery: () => Promise<BatteryManager>;
}

export const Battery = () => {
  const dispatch = useDispatch();
  const btLevel = useSelector(
    (state: AllReducers) => state.setting.system.power.battery,
  );

  const updateBatteryStatus = useCallback(
    (bt: BatteryManager) => {
      let level = bt.level * 100 || 100;
      if (bt.charging) {
        level = -level;
      }
      dispatch({
        type: 'STNGSETV',
        payload: {
          path: 'system.power.battery',
          value: level,
        },
      });
    },
    [dispatch],
  );

  useEffect(() => {
    const nav = navigator as unknown as NavigatorWithBattery;
    if (nav.getBattery) {
      (async () => {
        const bt = await nav.getBattery();
        updateBatteryStatus(bt);
        bt.onlevelchange = () => updateBatteryStatus(bt);
        bt.onchargingchange = () => updateBatteryStatus(bt);
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { isCharging, level } = useMemo(() => {
    return {
      isCharging: btLevel < 0,
      level: Math.round(Math.abs(btLevel)),
    };
  }, [btLevel]);

  const handleMouseEnter = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      e.currentTarget.style.color = 'var(--theme-text-primary)';
    },
    [],
  );

  const handleMouseLeave = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      e.currentTarget.style.color = 'var(--theme-text-secondary)';
    },
    [],
  );

  return (
    <div
      className="flex items-center space-x-2 px-2 h-full rounded transition-colors hover:bg-white/10"
      style={{ color: 'var(--theme-text-secondary)' }}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      <div className="relative flex items-center">
        {isCharging && (
          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="8"
              height="8"
              viewBox="0 0 24 24"
              fill="currentColor"
            >
              <path d="M13 2L3 14H12V22L22 10H13V2Z" />
            </svg>
          </div>
        )}
        <IconPack Comp={BatteryFull} size={16} />
      </div>
      <span className="text-xs font-medium">{level}%</span>
    </div>
  );
};
