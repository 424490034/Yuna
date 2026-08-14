import { useCallback, useState } from 'react';
import { DLNADevice } from '../../../apis/dlna';
import { DLNAFavoriteDevice } from '../types';

const DLNA_FAVORITE_DEVICES_STORAGE_KEY = 'yuna:dlna:favorite-devices';
// info 旧版本 key（历史数据兼容读取）
const LEGACY_DLNA_FAVORITE_DEVICES_STORAGE_KEY = 'yuan:dlna:favorite-devices';
const MAX_FAVORITE_DEVICE_COUNT = 8;

const isFavoriteDevice = (value: unknown): value is DLNAFavoriteDevice => {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const target = value as Partial<DLNAFavoriteDevice>;
  return (
    typeof target.name === 'string'
    && typeof target.location === 'string'
    && typeof target.ip === 'string'
    && typeof target.port === 'number'
    && typeof target.controlURL === 'string'
    && typeof target.eventSubURL === 'string'
    && typeof target.lastUsedAt === 'number'
    && typeof target.useCount === 'number'
  );
};

const sortFavoriteDevices = (devices: DLNAFavoriteDevice[]) =>
  devices
    .sort((prev, next) => {
      if (next.useCount !== prev.useCount) {
        return next.useCount - prev.useCount;
      }

      return next.lastUsedAt - prev.lastUsedAt;
    })
    .slice(0, MAX_FAVORITE_DEVICE_COUNT);

const readFavoriteDevices = () => {
  try {
    // 兼容旧版本 key：新 key 无数据时回退读取旧 key
    const rawValue =
      window.localStorage.getItem(DLNA_FAVORITE_DEVICES_STORAGE_KEY) ??
      window.localStorage.getItem(LEGACY_DLNA_FAVORITE_DEVICES_STORAGE_KEY);
    if (!rawValue) {
      return [];
    }

    const parsedValue: unknown = JSON.parse(rawValue);
    if (!Array.isArray(parsedValue)) {
      return [];
    }

    return sortFavoriteDevices(parsedValue.filter(isFavoriteDevice));
  } catch {
    window.localStorage.removeItem(DLNA_FAVORITE_DEVICES_STORAGE_KEY);
    window.localStorage.removeItem(LEGACY_DLNA_FAVORITE_DEVICES_STORAGE_KEY);
    return [];
  }
};

const persistFavoriteDevices = (list: DLNAFavoriteDevice[]) => {
  window.localStorage.setItem(DLNA_FAVORITE_DEVICES_STORAGE_KEY, JSON.stringify(list));
};

export const useDLNAFavoriteDevices = () => {
  /** 常用设备列表 */
  const [favoriteDevices, setFavoriteDevices] = useState<DLNAFavoriteDevice[]>(readFavoriteDevices);

  /** 写入或更新常用设备 */
  const upsertFavoriteDevice = useCallback((device: DLNADevice) => {
    setFavoriteDevices((current) => {
      const existed = current.find((item) => item.location === device.location);
      const nextDevice: DLNAFavoriteDevice = {
        ...device,
        lastUsedAt: Date.now(),
        useCount: (existed?.useCount ?? 0) + 1,
      };
      const nextList = sortFavoriteDevices([
        nextDevice,
        ...current.filter((item) => item.location !== device.location),
      ]);

      persistFavoriteDevices(nextList);
      return nextList;
    });
  }, []);

  /** 删除常用设备 */
  const removeFavoriteDevice = useCallback((deviceLocation: string) => {
    setFavoriteDevices((current) => {
      const nextList = current.filter((item) => item.location !== deviceLocation);
      persistFavoriteDevices(nextList);
      return nextList;
    });
  }, []);

  /** 清理离线常用设备 */
  const clearOfflineFavoriteDevices = useCallback((onlineLocations: string[]) => {
    setFavoriteDevices((current) => {
      const onlineLocationSet = new Set(onlineLocations);
      const nextList = current.filter((item) => onlineLocationSet.has(item.location));
      persistFavoriteDevices(nextList);
      return nextList;
    });
  }, []);

  return {
    favoriteDevices,
    upsertFavoriteDevice,
    removeFavoriteDevice,
    clearOfflineFavoriteDevices,
  };
};
