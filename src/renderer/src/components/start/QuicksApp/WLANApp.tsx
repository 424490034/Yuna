import React, { useCallback, useEffect, useMemo } from 'react';
import { QuicksAppProps } from '.';
import { Icon } from '../../General';
import {
  useWLANConnected,
  useWLANConnectionType,
  useWLANEnabledStatus,
  useWLANSetEnabled,
} from '../../../apis/wlan';
import { Spinner } from '../../Spinner';
import { AllReducers } from '../../../reducers';
import { useSelector } from 'react-redux';

type WLANAppProps = QuicksAppProps;

export const WLANApp = ({ qk }: WLANAppProps) => {
  const sidepane = useSelector((state: AllReducers) => state.sidepane);

  const [
    { data: enabledStatus, loading: enabledLoading },
    refreshWLANEnabledStatus,
  ] = useWLANEnabledStatus();

  const [, updateEnabled] = useWLANSetEnabled();

  const [
    { data: connectionType, loading: connectionTypeLoading },
    fetchConnectionType,
  ] = useWLANConnectionType();

  const [
    { data: connectedInfo, loading: connectedInfoLoading },
    fetchConnected,
  ] = useWLANConnected();

  const handleInit = useCallback(async () => {
    await refreshWLANEnabledStatus();
    const { data } = await fetchConnectionType();

    if (data.type === 'wireless') {
      await fetchConnected();
    }
  }, [refreshWLANEnabledStatus, fetchConnectionType, fetchConnected]);

  const handleCheckoutWlan = useCallback(async () => {
    if (connectionType && connectionType.type === 'wireless') {
      await updateEnabled({
        data: { enabled: !enabledStatus },
      });
      handleInit();
    }
  }, [connectionType, enabledStatus, handleInit, updateEnabled]);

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
    if (connectionType?.type === 'wireless') {
      if (!connectedInfo) {
        return qk.name;
      }

      if (connectedInfo && connectedInfo?.length > 1) {
        return `已连接(${connectedInfo?.length})`;
      }

      return connectedInfo[0]?.ssid || qk.name;
    }

    return qk.name;
  }, [connectedInfo, connectionType?.type, enabledStatus, qk.name]);

  useEffect(() => {
    if (!sidepane.hide) {
      handleInit();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sidepane.hide]);

  return (
    <Spinner
      loading={enabledLoading || connectionTypeLoading || connectedInfoLoading}
    >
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
