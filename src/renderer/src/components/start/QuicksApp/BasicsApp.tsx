import React, { useCallback } from 'react';
import { QuicksAppProps } from '.';
import { Icon } from '../../General';

type BasicsAppProps = QuicksAppProps;

export const BasicsApp = ({
  qk,
  onClickDispatch,
  pnstates,
  idx,
}: BasicsAppProps) => {
  const handleDispatch = useCallback(() => {
    onClickDispatch({
      action: qk.action as string,
      payload: qk.payload || qk.state,
    });
  }, [onClickDispatch, qk.action, qk.payload, qk.state]);

  return (
    <div className="qkGrp">
      <div
        className="qkbtn handcr prtclk"
        onClick={handleDispatch}
        data-action={qk.action}
        data-payload={qk.payload || qk.state}
        data-state={pnstates[idx]}
      >
        <Icon
          className="quickIcon"
          ui={qk.ui}
          src={qk.src}
          width={14}
          invert={pnstates[idx] ? true : null}
        />
      </div>
      <div className="qktext">{qk.name}</div>
    </div>
  );
};
