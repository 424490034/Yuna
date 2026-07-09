import { useCallback, useEffect, useMemo } from 'react';
import {
  useWLANConnected,
  useWLANConnectionType,
  useWLANEnabledStatus,
  useWLANSetEnabled,
} from '../../../../../../../../../apis/wlan';
import {
  useBluetoothConnected,
  useBluetoothEnabledStatus,
  useBluetoothSetEnabled,
} from '../../../../../../../../../apis/bluetooth';
import type { ControlCenterToggleModel } from '../types';

type NetworkModels = {
  wlan: ControlCenterToggleModel;
  bluetooth: ControlCenterToggleModel;
};

export const useNetworkModels = (isOpen: boolean): NetworkModels => {
  const [
    { data: wlanEnabled, loading: wlanEnabledLoading },
    refreshWlanStatus,
  ] = useWLANEnabledStatus();
  const [{ loading: setWlanLoading }, setWlanEnabled] = useWLANSetEnabled();
  const [{ data: wlanType, loading: wlanTypeLoading }, fetchWlanType] =
    useWLANConnectionType();
  const [
    { data: wlanConnected, loading: wlanConnectedLoading },
    fetchWlanConnected,
  ] = useWLANConnected();

  const [{ data: btEnabled, loading: btEnabledLoading }, refreshBtStatus] =
    useBluetoothEnabledStatus(true);
  const [{ loading: setBtLoading }, setBtEnabled] = useBluetoothSetEnabled();
  const [
    { data: btConnected, loading: btConnectedLoading },
    refreshBtConnected,
  ] = useBluetoothConnected(true);

  useEffect(() => {
    if (isOpen) {
      refreshWlanStatus();
      fetchWlanType();
      fetchWlanConnected();
      refreshBtStatus();
      refreshBtConnected();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const onToggleWifi = useCallback(async () => {
    const nextEnabled = !(wlanEnabled ?? false);
    await setWlanEnabled({ data: { enabled: nextEnabled } });
    await refreshWlanStatus();
    const { data } = await fetchWlanType();
    if (data?.type === 'wireless') {
      fetchWlanConnected();
    }
  }, [
    wlanEnabled,
    setWlanEnabled,
    refreshWlanStatus,
    fetchWlanType,
    fetchWlanConnected,
  ]);

  const onToggleBluetooth = useCallback(async () => {
    const nextEnabled = !(btEnabled ?? false);
    await setBtEnabled({ data: { enabled: nextEnabled } });
    refreshBtStatus();
    refreshBtConnected();
  }, [btEnabled, setBtEnabled, refreshBtStatus, refreshBtConnected]);

  const wlanText = useMemo(() => {
    if (!(wlanEnabled ?? false)) return '已关闭';
    if (wlanType?.type === 'wireless') {
      if (wlanConnected && wlanConnected.length > 0) {
        return wlanConnected[0]?.ssid || '已连接';
      }
      return '未连接';
    }
    return '开启';
  }, [wlanEnabled, wlanType?.type, wlanConnected]);

  const btText = useMemo(() => {
    if (!(btEnabled ?? false)) return '已关闭';
    if (btConnected && btConnected.length > 0) {
      if (btConnected.length > 1) {
        return `已连接(${btConnected.length}个)`;
      }
      return btConnected[0]?.name || '已连接';
    }
    return '开启';
  }, [btEnabled, btConnected]);

  const wlanLoading = useMemo(
    () =>
      wlanEnabledLoading ||
      wlanTypeLoading ||
      wlanConnectedLoading ||
      setWlanLoading,
    [wlanEnabledLoading, wlanTypeLoading, wlanConnectedLoading, setWlanLoading],
  );

  const btLoading = useMemo(
    () => btEnabledLoading || btConnectedLoading || setBtLoading,
    [btEnabledLoading, btConnectedLoading, setBtLoading],
  );

  return {
    wlan: {
      enabled: wlanEnabled ?? false,
      text: wlanText,
      loading: wlanLoading,
      onToggle: onToggleWifi,
    },
    bluetooth: {
      enabled: btEnabled ?? false,
      text: btText,
      loading: btLoading,
      onToggle: onToggleBluetooth,
    },
  };
};
