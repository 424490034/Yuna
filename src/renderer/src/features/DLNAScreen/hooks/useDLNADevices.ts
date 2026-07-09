import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { message } from 'antd';
import {
  DLNADevice,
  useDLNADiscoverDevices,
  useDLNAGetDevices,
  useDLNAGetDeviceStatus,
} from '../../../apis/dlna';
import { DLNAFavoriteDevice } from '../types';
import { useDLNAFavoriteDevices } from './useDLNAFavoriteDevices';

/** 设备选择结果 */
type SelectFavoriteResult = {
  location: string;
  device: DLNADevice;
};

/** 设备管理子hook返回类型 */
export type DLNADevicesContext = {
  /** 设备列表 */
  deviceList: DLNADevice[];
  /** 选中设备地址 */
  selectedDeviceLocation?: string;
  /** 选中设备信息 */
  selectedDevice?: DLNADevice;
  /** 正在检测在线状态的设备地址 */
  checkingFavoriteDeviceLocation?: string;
  /** 常用设备列表 */
  favoriteDevices: DLNAFavoriteDevice[];
  /** 设备发现加载中 */
  discoverLoading: boolean;
  /** 设备刷新加载中 */
  refreshLoading: boolean;
  /** 初始化完成 */
  booted: boolean;
  /** 选择设备 */
  selectDevice: (device: DLNADevice) => void;
  /** 选择常用设备（返回选中结果供上层刷新会话） */
  selectFavoriteDevice: (device: DLNAFavoriteDevice) => Promise<SelectFavoriteResult | undefined>;
  /** 移除常用设备 */
  removeFavoriteDevice: (deviceLocation: string) => void;
  /** 清理离线常用设备 */
  clearOfflineFavoriteDevices: () => void;
  /** 记录设备使用（投送成功后调用） */
  upsertFavoriteDevice: (device: DLNADevice) => void;
  /** 重新扫描设备 */
  reloadDevices: () => Promise<void>;
};

/** 设备管理子hook：负责设备发现、加载、选择 */
export const useDLNADevices = (): DLNADevicesContext => {
  /* API hooks */
  const [discoverState, discoverDevices] = useDLNADiscoverDevices();
  const [getDevicesState, getDevices] = useDLNAGetDevices();
  const [deviceStatusState, getDeviceStatus] = useDLNAGetDeviceStatus();
  const {
    favoriteDevices,
    upsertFavoriteDevice,
    removeFavoriteDevice,
    clearOfflineFavoriteDevices: clearOfflineInStore,
  } = useDLNAFavoriteDevices();

  /* 请求函数引用，避免 useEffect 闭包问题 */
  const requestRef = useRef({ discoverDevices, getDevices });

  /* 设备相关状态 */
  const [deviceList, setDeviceList] = useState<DLNADevice[]>([]);
  const [selectedDeviceLocation, setSelectedDeviceLocation] = useState<string>();
  const [checkingFavoriteDeviceLocation, setCheckingFavoriteDeviceLocation] = useState<string>();
  /* 初始化完成标记 */
  const [booted, setBooted] = useState(false);

  /* 同步请求函数引用 */
  useEffect(() => {
    requestRef.current = { discoverDevices, getDevices };
  }, [discoverDevices, getDevices]);

  /* 当前选中设备（派生状态） */
  const selectedDevice = useMemo(
    () => deviceList.find((device) => device.location === selectedDeviceLocation),
    [deviceList, selectedDeviceLocation],
  );

  /* 加载设备列表 */
  const loadDevices = useCallback(
    async (shouldSelectDefault: boolean) => {
      try {
        const response = await getDevices();
        const list = response?.data ?? [];
        setDeviceList(list);
        if (shouldSelectDefault && list.length > 0) {
          setSelectedDeviceLocation(list[0].location);
        }
      } catch {
        message.error('加载设备失败');
      }
    },
    [getDevices],
  );

  /* 选择设备 */
  const selectDevice = useCallback((device: DLNADevice) => {
    setSelectedDeviceLocation(device.location);
    upsertFavoriteDevice(device);
  }, [upsertFavoriteDevice]);

  /* 选择常用设备：校验在线状态并更新列表 */
  const selectFavoriteDevice = useCallback(
    async (device: DLNAFavoriteDevice): Promise<SelectFavoriteResult | undefined> => {
      setCheckingFavoriteDeviceLocation(device.location);
      try {
        const response = await getDeviceStatus({ data: { deviceLocation: device.location } });
        if (!response?.data?.online) {
          message.warning('设备不在线，请重新扫描后再试');
          return undefined;
        }

        const nextDevice = response.data.matchedDevice ?? device;
        setDeviceList((current) => {
          const exists = current.some((item) => item.location === nextDevice.location);
          if (!exists) {
            return [nextDevice, ...current];
          }

          return current.map((item) => (item.location === nextDevice.location ? nextDevice : item));
        });
        setSelectedDeviceLocation(nextDevice.location);
        upsertFavoriteDevice(nextDevice);
        return { location: nextDevice.location, device: nextDevice };
      } catch {
        message.error('设备在线检测失败');
        return undefined;
      } finally {
        setCheckingFavoriteDeviceLocation(undefined);
      }
    },
    [getDeviceStatus, upsertFavoriteDevice],
  );

  /* 清理离线常用设备 */
  const clearOfflineFavoriteDevices = useCallback(() => {
    clearOfflineInStore(deviceList.map((device) => device.location));
  }, [clearOfflineInStore, deviceList]);

  /* 重新扫描设备 */
  const reloadDevices = useCallback(async () => {
    await discoverDevices();
    await loadDevices(false);
  }, [discoverDevices, loadDevices]);

  /* 初始化：发现并加载设备 */
  useEffect(() => {
    void (async () => {
      try {
        await requestRef.current.discoverDevices();
        const response = await requestRef.current.getDevices();
        const list = response?.data ?? [];
        setDeviceList(list);
        if (list.length > 0) {
          setSelectedDeviceLocation(list[0].location);
        }
      } finally {
        setBooted(true);
      }
    })();
  }, []);

  return {
    deviceList,
    selectedDeviceLocation,
    selectedDevice,
    checkingFavoriteDeviceLocation,
    favoriteDevices,
    discoverLoading: discoverState.loading,
    refreshLoading: getDevicesState.loading || deviceStatusState.loading,
    booted,
    selectDevice,
    selectFavoriteDevice,
    removeFavoriteDevice,
    upsertFavoriteDevice,
    clearOfflineFavoriteDevices,
    reloadDevices,
  };
};
