import React, { useCallback, useEffect, useMemo } from 'react';
import { QuicksAppProps } from '.';
import {
  useBluetoothConnected,
  useBluetoothEnabledStatus,
  useBluetoothSetEnabled,
} from '../../../apis/bluetooth';
import { Spinner } from '../../Spinner';
import { Icon } from '../../General';
import { AllReducers } from '../../../reducers';
import { useSelector } from 'react-redux';

type BluetoothAppProps = QuicksAppProps;

export const BluetoothApp = ({ qk }: BluetoothAppProps) => {
  const sidepane = useSelector((state: AllReducers) => state.sidepane);

  const [
    { data: enabledStatus, loading: enabledLoading },
    refreshBluetoothEnabledStatus,
  ] = useBluetoothEnabledStatus(true);

  const [{ loading: setEnabledLoading }, updateEnabled] =
    useBluetoothSetEnabled();

  const [{ data: connectedList, loading: connectedLoading }, refreshConnected] =
    useBluetoothConnected(true);

  const handleInit = useCallback(async () => {
    await refreshBluetoothEnabledStatus();
    await refreshConnected();
  }, [refreshBluetoothEnabledStatus, refreshConnected]);

  const handleCheckoutWlan = useCallback(async () => {
    await updateEnabled({
      data: { enabled: !enabledStatus },
    });
    handleInit();
  }, [enabledStatus, handleInit, updateEnabled]);

  const handleDispatch = useCallback(() => {
    handleCheckoutWlan();
    // onClickDispatch({
    //   action: qk.action as string,
    //   payload: qk.payload || qk.state,
    // });
  }, [handleCheckoutWlan]);

  const text = useMemo(() => {
    if (!enabledStatus) {
      return qk.name;
    }
    if (!connectedList) {
      return qk.name;
    }

    if (connectedList && connectedList?.length > 1) {
      return `已连接(${connectedList?.length})`;
    }

    return connectedList[0]?.name || qk.name;
  }, [connectedList, enabledStatus, qk.name]);

  useEffect(() => {
    if (!sidepane.hide) {
      handleInit();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sidepane.hide]);

  return (
    <Spinner loading={enabledLoading || connectedLoading || setEnabledLoading}>
      <div className="qkGrp">
        <div
          className="qkbtn handcr prtclk"
          onClick={handleDispatch}
          data-action={qk.action}
          data-payload={qk.payload || qk.state}
          data-state={enabledStatus}
        >
          <Icon
            className="quickIcon"
            ui={qk.ui}
            src={qk.src}
            width={14}
            invert={enabledStatus ? true : null}
          />
        </div>
        <div className="qktext" title={text}>
          {text}
        </div>
      </div>
    </Spinner>
  );
};
